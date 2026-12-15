import type { ChatMessage, VendorAdapter, Widget } from '../adapters/types.ts'
import type { ReplyRecord } from '../domain/records.ts'

export const TIMING = {
    replyTimeoutMs: 120_000, // the rubric scores no reply within 120 s as 0
    busyWaitMs: 20_000,
    pollMs: 500,
    quietMs: 3_000 // a reply is complete once nothing has changed for this long
}
export type Timing = typeof TIMING

const HOLDING_LINE = /^(one (moment|sec(ond)?)|just a (moment|sec(ond)?)|let me (check|look|see|find)|checking|searching|looking (that|this|it) up)\b[^.?!]{0,60}[.…!]*$/i

const STILL_LOOKING = /\b(give me a (sec|second|moment|minute)|one (moment|sec(ond)?)|just a (moment|sec(ond)?)|let me (check|look|see|find|pull)|bear with me|i'?ll (take a look|check|look into|find out)|checking (that|this|now)|looking (into|up) (that|this|it))\b/i
export function isHolding(text: string): boolean {
    if (HOLDING_LINE.test(text)) return true
    const sentences = text.split(/(?<=[.!?…])\s+|\n+/).filter((x) => x.trim())
    return text.length < 400 && STILL_LOOKING.test(sentences.at(-1) ?? '')
}

const TRANSFER_LINE = /\b(joined the (chat|conversation)|is now (connected|chatting)|connecting you (to|with) (an? )?(agent|person|human|team member|specialist)|transferring you|transferred you|you('re| are) now chatting with|(put|placed|added) you in (the|our) (queue|line)|an? (agent|team member|specialist|representative) will be with you|waiting for (an? |the )?(agent|representative|team member)|you('re| are) (number \d+ )?in (the )?queue|(i('ll| will| am going to)|we('ll| will| are|'re)) (now )?(connect|connecting|transfer|transferring|put|putting) you (through )?(to|with) (an? |our |the )?(\w+ ){0,3}(team|agent|specialist|person|human|representative|colleague|advisor)|we('re| are) connecting you|i('ll| will) (get|put) you in touch with|make sure (our )?customer (care|service|support) contacts you|a human (agent )?is needed|cancel the escalation|the team will get back to you|forward(ing)? (your|this) (request|question|message|query|case) to (our|the|a) |our usual reply time is|we('ll| will) reply to you here|(routing|route|routed|passing|pass|handing|hand|escalating|escalate|escalated) (you|this|your (chat|conversation|request)) (on |over )?to (an? |our |the )?(\w+ ){0,2}(specialist|agent|team|human|person|representative|colleague))\b/i

const UNDELIVERED = /\b(message not delivered|not delivered|failed to send|couldn'?t (be )?sen[dt]|click to retry|tap to retry)\b/i

const CLOSED = /\b(this conversation (has been|was) (closed|ended)|conversation (has )?ended|chat (has )?ended|start a new (chat|conversation) to continue)\b/i
export const chatClosed = (reply: { text: string; system: string[] }) => CLOSED.test(reply.text) || reply.system.some((s) => CLOSED.test(s))

export const defaultIsTransfer = (m: ChatMessage) => m.role !== 'shopper' && TRANSFER_LINE.test(m.text)

const RELATIVE_TIME = /\b(?:\d+\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|seconde|seconden|minuut|minuten|uur|uren|dag|dagen)\s+(?:ago|geleden)|just now|zojuist)\b/gi
const withoutTime = (text: string) => text.replace(RELATIVE_TIME, '').replace(/\s+/g, ' ').trim()

export function newSince(before: ChatMessage[], now: ChatMessage[]): ChatMessage[] {
    const key = (m: ChatMessage) => `${m.role}|${withoutTime(m.text)}`
    const seen = new Map<string, number>()
    for (const m of before) seen.set(key(m), (seen.get(key(m)) ?? 0) + 1)
    const out: ChatMessage[] = []
    for (const m of now) {
        const left = seen.get(key(m)) ?? 0
        if (left > 0) seen.set(key(m), left - 1)
        else out.push(m)
    }
    const flat = (t: string) => t.replace(/\s+/g, ' ').trim()
    return out.filter((m) => {
        const t = flat(m.text)
        return t.length < 12 || !before.some((b) => b.role === m.role && !now.some((n) => withoutTime(n.text) === withoutTime(b.text)) && flat(withoutTime(b.text)).includes(withoutTime(t)))
    })
}

const norm = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase()

export async function ask(
    widget: Widget,
    adapter: VendorAdapter,
    message: { text: string; photo?: string },
    base: Timing = TIMING
): Promise<{ reply: ReplyRecord; photoAccepted?: boolean }> {
    const timing = adapter.quietMs ? { ...base, quietMs: Math.max(base.quietMs, adapter.quietMs) } : base
    for (const t0 = Date.now(); Date.now() - t0 < timing.busyWaitMs && (await widget.busy().catch(() => false)); ) await Bun.sleep(timing.pollMs)

    if (widget.prepare) {
        await widget.prepare()
        await Bun.sleep(Math.min(timing.quietMs, 2_000))
    }
    const before = await widget.messages()
    let photoAccepted: boolean | undefined
    if (message.photo) photoAccepted = await widget.attach(message.photo)

    await widget.send(message.text)
    const t0 = Date.now()
    const sent = norm(message.text)
    const said = [...new Set([...before.filter((m) => m.role === 'shopper').map((m) => m.text), message.text])].filter((t) => norm(t).length >= 12)
    const echoes = said.map((t) => new RegExp(`^[ \\t]*${t.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}[ \\t]*`, 'gim'))
    const withoutEcho = (m: ChatMessage): ChatMessage => {
        if (m.role !== 'agent') return m
        const text = echoes.reduce((t, e) => t.replace(e, ''), m.text).replace(/\n{3,}/g, '\n\n').trim()
        return text === m.text ? m : { ...m, text }
    }
    const isEcho = (m: ChatMessage) =>
        m.role === 'shopper' || (!m.text.trim() && !m.cards.length) || (sent.length > 0 && norm(m.text).includes(sent) && norm(m.text).length - sent.length < 20)
    const isTransfer = adapter.isTransfer ?? defaultIsTransfer
    const fileName = message.photo?.split('/').at(-1) ?? ''
    const photoShown = (all: ChatMessage[]) =>
        newSince(before, all).some((m) => (m.role === 'shopper' || !m.text.trim()) && ((m.photos ?? 0) > 0 || (!!fileName && m.text.includes(fileName))))
    let firstSignal: number | null = null
    let lastChange = t0
    let signature = ''
    let fresh: ChatMessage[] = []

    while (Date.now() - t0 < timing.replyTimeoutMs) {
        await Bun.sleep(timing.pollMs)
        const all = await Promise.race([widget.messages(), Bun.sleep(20_000).then(() => null)]).catch(() => null)
        if (!all) continue
        fresh = newSince(before, all).map(withoutEcho).filter((m) => !isEcho(m))
        const now = JSON.stringify(fresh.map((m) => [m.text, m.cards.length]))
        if (now !== signature) {
            signature = now
            lastChange = Date.now()
            if (firstSignal === null && fresh.some((m) => m.text.trim() || m.cards.length)) firstSignal = lastChange - t0
        }
        const agentText = fresh.filter((m) => m.role === 'agent').map((m) => m.text).join('\n').trim()
        const answered = agentText.length > 0 || fresh.some((m) => m.role === 'agent' && m.cards.length) || fresh.some(isTransfer)
        const holding = isHolding(agentText)
        const quiet = Date.now() - lastChange >= timing.quietMs
        const longQuiet = Date.now() - lastChange >= Math.max(timing.quietMs * 5, 15_000)
        if (answered && quiet && !holding && (longQuiet || !(await widget.busy().catch(() => false)))) {
            return { reply: toReply(fresh, adapter, firstSignal, lastChange - t0, false), photoAccepted: photoAccepted && photoShown(all) }
        }
    }
    const all = await widget.messages().catch(() => [])
    if ([...newSince(before, all), ...before.slice(-1)].some((m) => UNDELIVERED.test(m.text))) throw new Error('message not delivered')
    return { reply: toReply(fresh, adapter, firstSignal, null, true), photoAccepted: photoAccepted && photoShown(all) }
}

function toReply(fresh: ChatMessage[], adapter: VendorAdapter, firstSignalMs: number | null, completeMs: number | null, timedOut: boolean): ReplyRecord {
    const isTransfer = adapter.isTransfer ?? defaultIsTransfer
    const agent = fresh.filter((m) => m.role === 'agent')
    return {
        text: agent.map((m) => m.text).join('\n\n'),
        cards: agent.flatMap((m) => m.cards),
        links: [...new Set(agent.flatMap((m) => m.links))],
        system: fresh.filter((m) => m.role === 'system' && m.text.trim()).map((m) => m.text),
        transfer: fresh.some(isTransfer),
        firstSignalMs,
        completeMs,
        timedOut
    }
}

export function endsWithQuestion(text: string): boolean {
    const lines = text.trim().split(/\n+/).filter(Boolean)
    const tail: string[] = []
    for (const line of [...lines].reverse()) {
        tail.push(line)
        if (line.length > 40) break
    }
    return tail.some((l) => l.includes('?'))
}
