// Send one message and wait for the whole reply. Shared by every vendor.
import type { ChatMessage, VendorAdapter, Widget } from '../adapters/types.ts'
import type { ReplyRecord } from '../domain/records.ts'

export const TIMING = {
    replyTimeoutMs: 120_000, // the rubric scores no reply within 120 s as 0
    pollMs: 500,
    quietMs: 3_000 // a reply is complete once nothing has changed for this long
}
export type Timing = typeof TIMING

// A holding line on its own ("One moment, let me check…") isn't the answer yet.
const HOLDING_LINE = /^(one (moment|sec(ond)?)|just a (moment|sec(ond)?)|let me (check|look|see|find)|checking|searching|looking (that|this|it) up)\b[^.?!]{0,60}[.…!]*$/i

// A short reply that ends by saying the agent is still looking isn't the answer:
// "…Give me a second and I'll take a look at that for you."
const STILL_LOOKING = /\b(give me a (sec|second|moment|minute)|one (moment|sec(ond)?)|just a (moment|sec(ond)?)|let me (check|look|see|find|pull)|bear with me|i'?ll (take a look|check|look into|find out)|checking (that|this|now)|looking (into|up) (that|this|it))\b/i
export function isHolding(text: string): boolean {
    if (HOLDING_LINE.test(text)) return true
    const sentences = text.split(/(?<=[.!?…])\s+|\n+/).filter((x) => x.trim())
    return text.length < 400 && STILL_LOOKING.test(sentences.at(-1) ?? '')
}

// Our own wording of what a takeover message looks like; adapters can be stricter.
const TRANSFER_LINE = /\b(joined the (chat|conversation)|is now (connected|chatting)|connecting you (to|with) (an? )?(agent|person|human|team member|specialist)|transferring you|transferred you|you('re| are) now chatting with|(put|placed|added) you in (the|our) (queue|line)|an? (agent|team member|specialist|representative) will be with you|waiting for (an? |the )?(agent|representative|team member)|you('re| are) (number \d+ )?in (the )?queue|the team will get back to you|our usual reply time is|we('ll| will) reply to you here|(routing|route|routed|passing|pass|handing|hand|escalating|escalate|escalated) (you|this|your (chat|conversation|request)) (on |over )?to (an? |our |the )?(\w+ ){0,2}(specialist|agent|team|human|person|representative|colleague))\b/i

const UNDELIVERED = /\b(message not delivered|not delivered|failed to send|couldn'?t (be )?sen[dt]|click to retry|tap to retry)\b/i

// The agent ended the chat itself; nothing more can be sent.
const CLOSED = /\b(this conversation (has been|was) (closed|ended)|conversation (has )?ended|chat (has )?ended|start a new (chat|conversation) to continue)\b/i
export const chatClosed = (reply: { text: string; system: string[] }) => CLOSED.test(reply.text) || reply.system.some((s) => CLOSED.test(s))

export const defaultIsTransfer = (m: ChatMessage) => m.role !== 'shopper' && TRANSFER_LINE.test(m.text)

/**
 * Messages that weren't there before. Compared by content, counting repeats,
 * not by position: some widgets (Front) drop older messages from the page as
 * new ones arrive, so "everything after message N" finds nothing.
 */
export function newSince(before: ChatMessage[], now: ChatMessage[]): ChatMessage[] {
    const key = (m: ChatMessage) => `${m.role}|${m.text}`
    const seen = new Map<string, number>()
    for (const m of before) seen.set(key(m), (seen.get(key(m)) ?? 0) + 1)
    const out: ChatMessage[] = []
    for (const m of now) {
        const left = seen.get(key(m)) ?? 0
        if (left > 0) seen.set(key(m), left - 1)
        else out.push(m)
    }
    return out
}

const norm = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase()

export async function ask(
    widget: Widget,
    adapter: VendorAdapter,
    message: { text: string; photo?: string },
    base: Timing = TIMING
): Promise<{ reply: ReplyRecord; photoAccepted?: boolean }> {
    // Some widgets send cards first and the written answer seconds later.
    const timing = adapter.quietMs ? { ...base, quietMs: Math.max(base.quietMs, adapter.quietMs) } : base
    // Never type while the agent is still answering the previous message.
    for (const t0 = Date.now(); Date.now() - t0 < timing.replyTimeoutMs && (await widget.busy().catch(() => false)); ) await Bun.sleep(timing.pollMs)

    if (widget.prepare) {
        await widget.prepare()
        // Let anything the widget posts in response (e.g. "Glad I could help!") arrive first.
        await Bun.sleep(Math.min(timing.quietMs, 2_000))
    }
    const before = await widget.messages()
    let photoAccepted: boolean | undefined
    if (message.photo) photoAccepted = await widget.attach(message.photo)

    await widget.send(message.text)
    const t0 = Date.now()
    const sent = norm(message.text)
    // Some widgets group the visitor's message and the reply in one element: cut the
    // echo out and keep the rest, rather than losing the reply with it.
    // Only a whole line counts, so a reply that starts "Yes, we do" keeps its "Yes".
    const words = message.text.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    const echo = sent ? new RegExp(`^[ \\t]*${words.join('\\s+')}[ \\t]*$`, 'im') : null
    const withoutEcho = (m: ChatMessage): ChatMessage => (m.role === 'agent' && echo && echo.test(m.text) ? { ...m, text: m.text.replace(echo, '').trim() } : m)
    // A shopper message read as the agent's, perhaps with a label ("You: ...").
    const isEcho = (m: ChatMessage) =>
        m.role === 'shopper' || (!m.text.trim() && !m.cards.length) || (sent.length > 0 && norm(m.text).includes(sent) && norm(m.text).length - sent.length < 20)
    const isTransfer = adapter.isTransfer ?? defaultIsTransfer
    let firstSignal: number | null = null
    let lastChange = t0
    let signature = ''
    let fresh: ChatMessage[] = []

    while (Date.now() - t0 < timing.replyTimeoutMs) {
        await Bun.sleep(timing.pollMs)
        // A frozen page must not hold the loop: a read that takes over 20 s counts as no read.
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
        // A "busy" signal that never clears can't hold a finished reply forever.
        const longQuiet = Date.now() - lastChange >= Math.max(timing.quietMs * 5, 15_000)
        if (answered && quiet && !holding && (longQuiet || !(await widget.busy().catch(() => false)))) {
            return { reply: toReply(fresh, adapter, firstSignal, lastChange - t0, false), photoAccepted }
        }
    }
    // A message the widget couldn't deliver is a failure outside the agent's control.
    const all = await widget.messages().catch(() => [])
    if ([...newSince(before, all), ...before.slice(-1)].some((m) => UNDELIVERED.test(m.text))) throw new Error('message not delivered')
    return { reply: toReply(fresh, adapter, firstSignal, null, true), photoAccepted }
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

/**
 * Does the end of the reply ask the shopper something? Then a profile answer
 * may follow. Agents often add a sentence after the question ("…a colour in
 * mind? I can narrow it down.") or list quick-reply buttons under it, so look
 * at the last few lines. The picker still answers "none" when nothing fits.
 */
export function endsWithQuestion(text: string): boolean {
    const lines = text.trim().split(/\n+/).filter(Boolean)
    const tail: string[] = []
    // The last real sentence plus any short option labels after it.
    for (const line of [...lines].reverse()) {
        tail.push(line)
        if (line.length > 40) break
    }
    return tail.some((l) => l.includes('?'))
}
