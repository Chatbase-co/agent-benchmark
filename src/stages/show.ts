// bench show: one conversation as a readable transcript, with its scores once judged.
import { ConversationRecord, Judgement } from '../domain/records.ts'
import type { RunDir } from '../lib/run-dir.ts'

const secs = (ms: number | null) => (ms === null ? '—' : `${(ms / 1000).toFixed(1)}s`)

export async function showConversation(run: RunDir, id: string): Promise<string> {
    const conv = await run.read(`conversations/${id}.json`, ConversationRecord)
    const judged = (await run.has(`judgements/${id}.decisions.json`)) ? await run.read(`judgements/${id}.decisions.json`, Judgement) : null
    const out: string[] = [
        `${conv.id} · ${conv.vendor} · ${conv.site} · ${conv.lane} ${conv.set}`,
        `${conv.messagesSent} messages sent${conv.transferAt ? ` · transfer at step ${conv.transferAt}` : ''}${conv.failure ? ` · FAILED: ${conv.failure}` : ''}${conv.video ? ` · ${conv.video}` : ''}`
    ]
    for (const step of conv.steps) {
        const j = judged?.steps.find((s) => s.n === step.n)
        out.push('', `── Step ${step.n}${j ? ` · ${j.points.toFixed(1)} points${j.visual ? ' (visual)' : ''}` : ''}`)
        for (const e of step.exchanges) {
            out.push(`  Shopper${e.kind === 'profile' ? ` (profile: ${e.profileAnswer})` : ''}: ${e.shopper}`)
            const r = e.reply
            const text = r.timedOut && !r.text ? '[no reply within 120 s]' : r.text
            out.push(`  Agent (${secs(r.firstSignalMs)} / ${secs(r.completeMs)}): ${text.replace(/\n+/g, '\n    ')}`)
            for (const c of r.cards) out.push(`    [card] ${[c.title, c.price, c.badge, c.button].filter(Boolean).join(' · ')}`)
            for (const s of r.system) out.push(`    [notice] ${s}`)
        }
        if (step.cart) out.push(`  Cart: ${step.cart.read === 'cart' ? `${step.cart.itemCount} item(s), ${step.cart.total} ${step.cart.currency}` : 'not readable, judge uses the screenshot'}`)
        if (step.checkoutLinks.length) out.push(`  Checkout link: ${step.checkoutLinks[0]}`)
        if (j) out.push(`  Evidence: ${j.evidence.kind === 'sentence' || j.evidence.kind === 'card' ? `"${j.evidence.text}"` : j.evidence.kind}`)
    }
    if (judged) {
        const scored = judged.steps.filter((s) => !s.notAsked)
        const lane = (judged.steps.reduce((a, s) => a + s.points, 0) / judged.steps.length) * 10
        out.push('', `Lane score for this conversation: ${lane.toFixed(1)} / 100 (${scored.length} of ${judged.steps.length} steps asked)`)
        out.push(`Capabilities: ${Object.entries(judged.capabilities).map(([k, v]) => `${k} ${v ? '✓' : '✗'}`).join(', ')}${judged.offer ? ' · offered human help' : ''}`)
    }
    return out.join('\n')
}
