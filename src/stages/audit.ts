// bench audit: look for silent capture errors in a run before anything is
// judged. Every real-world adapter bug so far showed up as one of these.
import { ConversationRecord, type Exchange } from '../domain/records.ts'
import type { RunDir } from '../lib/run-dir.ts'

export type AuditFinding = { conversation: string; vendor: string; problem: string; steps: number[] }

const LABEL = /\b(said:|today at \d|just now|new messages?)\b|[•·]\s*(\d+\s?[smhdw]|seen|not seen yet)\s*$/im

/** True when the text is one passage repeated twice ("A. B. A. B."). */
const doubled = (t: string) => {
    const s = t.trim()
    if (s.length < 40) return false
    const half = s.slice(0, Math.floor(s.length / 2)).trim()
    return half.length > 20 && s.slice(Math.ceil(s.length / 2)).trim() === half
}

export function auditConversation(c: ConversationRecord): AuditFinding[] {
    const out: AuditFinding[] = []
    const add = (problem: string, steps: number[]) => steps.length && out.push({ conversation: c.id, vendor: c.vendor, problem, steps })
    if (c.failure) add(`failed: ${c.failure.split('\n')[0]?.slice(0, 120)}`, [c.steps.length + 1])
    const where = (test: (e: Exchange) => boolean) => [...new Set(c.steps.filter((s) => s.exchanges.some(test)).map((s) => s.n))]
    add('reply marked as timed out but has text (a busy signal that never cleared?)', where((e) => e.reply.timedOut && !!e.reply.text.trim()))
    add('empty reply that did not time out (reply not read?)', where((e) => !e.reply.timedOut && !e.reply.text.trim() && !e.reply.cards.length))
    add('no reply at all within 120 s (check the screenshot: was a reply missed?)', where((e) => e.reply.timedOut && !e.reply.text.trim()))
    add('label or timestamp lines left in the text', where((e) => LABEL.test(e.reply.text)))
    add('reply text repeated twice (nested selector?)', where((e) => doubled(e.reply.text)))
    add('card with a long title (a message read as a card?)', where((e) => e.reply.cards.some((card) => card.title.length > 120)))
    add('reply contains the shopper message (echo read as reply?)', where((e) => e.shopper.length > 20 && e.reply.text.includes(e.shopper)))
    add('photo not accepted by the chat', where((e) => !!e.photo && !e.photo.accepted))
    add('chat taken as closed because the text box stayed unusable (check the video)', c.closedWithoutNotice && c.closedAt ? [c.closedAt] : [])
    add('chat stopped answering (two steps in a row with no reply; check the video)', c.silentFrom ? [c.silentFrom] : [])
    add('step without a screenshot', c.steps.filter((s) => !s.screenshot).map((s) => s.n))
    return out
}

export async function auditStage(run: RunDir, log = console.log): Promise<AuditFinding[]> {
    const findings: AuditFinding[] = []
    for (const f of await run.list('conversations')) findings.push(...auditConversation(await run.read(f, ConversationRecord)))
    await run.write('audit.json', { auditedAt: new Date().toISOString(), findings })
    if (!findings.length) log('audit: no problems found')
    for (const x of findings) log(`${x.conversation} (${x.vendor}): ${x.problem} — step ${x.steps.join(', ')}`)
    return findings
}


/**
 * Findings a person has looked at and accepted as real agent behaviour (for
 * example a genuine no-reply), kept in the run folder as reviews.json.
 */
export type Review = { conversation: string; problem: string; note: string; by: string }

export async function loadReviews(run: RunDir): Promise<Review[]> {
    return (await run.has('reviews.json')) ? ((await run.file('reviews.json').json()) as Review[]) : []
}

export const isReviewed = (f: AuditFinding, reviews: Review[]) =>
    reviews.some((r) => r.conversation === f.conversation && f.problem.startsWith(r.problem))

export async function addReview(run: RunDir, review: Review) {
    const reviews = await loadReviews(run)
    reviews.push(review)
    await run.write('reviews.json', reviews)
}
