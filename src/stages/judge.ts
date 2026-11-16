// bench judge: one Decisions API request per conversation, blind.
// Resumable: a conversation that already has a judgement is skipped.
import { ALL_VENDOR_NAMES } from '../adapters/index.ts'
import { ConversationRecord, type Judgement } from '../domain/records.ts'
import { loadSets } from '../domain/sets.ts'
import { loadSites } from '../domain/sites.ts'
import { namesToHide } from '../judge/blind.ts'
import { DECISIONS_MODEL, decide } from '../judge/decisions.ts'
import { buildRequest, parseAnswers, type JudgeContext } from '../judge/request.ts'
import { rubricText } from '../judge/rubric.ts'
import type { RunDir } from '../lib/run-dir.ts'
import { answerKeysFor } from '../sites/answer-keys.ts'
import { auditConversation, isReviewed, loadReviews } from './audit.ts'

const dataUrl = async (path: string) => {
    const file = Bun.file(path)
    return `data:${file.type || 'image/png'};base64,${(await file.bytes()).toBase64()}`
}

export async function judgeStage(run: RunDir, opts: { log?: (line: string) => void; only?: string[]; acceptAudit?: boolean } = {}) {
    const log = opts.log ?? console.log
    const sets = await loadSets()
    const rubric = rubricText(sets.levels)
    const { sites } = await loadSites()
    const reviews = await loadReviews(run)
    let tokens = 0

    for (const file of await run.list('conversations')) {
        const conv = await run.read(file, ConversationRecord)
        if (opts.only && !opts.only.includes(conv.id)) continue
        const out = `judgements/${conv.id}.decisions.json`
        if (await run.has(out)) continue
        if (conv.steps.length === 0) {
            log(`${conv.id}: nothing to judge (${conv.failure ?? 'no steps'})`)
            continue
        }
        // A conversation with a capture problem is fixed and rerun, not judged.
        const problems = auditConversation(conv).filter((x) => !x.problem.startsWith('failed: chat did not open') && !isReviewed(x, reviews))
        if (problems.length && !opts.acceptAudit) {
            log(`${conv.id}: not judged, audit found: ${problems.map((x) => x.problem).join('; ')}`)
            continue
        }
        const set = sets.sets.find((s) => s.id === conv.set)
        const site = sites.find((s) => s.key === conv.site)
        if (!set || !site) throw new Error(`${conv.id}: unknown set or site`)

        const screenshots = new Map<number, string>()
        for (const s of conv.steps) if (s.screenshot) screenshots.set(s.n, await dataUrl(`${run.path}/${s.screenshot}`))
        const key = conv.photo ? (await answerKeysFor(site.key)).find((k) => k.id === conv.photo) : undefined
        const ctx: JudgeContext = {
            set,
            levels: sets.levels,
            rubric,
            hide: namesToHide(ALL_VENDOR_NAMES, site),
            screenshots,
            ...(key ? { photo: await dataUrl(key.photo), answerKey: { product: key.product, price: key.price, options: key.options } } : {})
        }
        const { input, questions, options } = buildRequest(conv, ctx)
        const response = await decide(input, questions)
        const judgement: Judgement = {
            conversation: conv.id,
            judge: 'decisions',
            model: DECISIONS_MODEL,
            ...parseAnswers(conv, ctx, options, response.answers),
            inputTokens: response.usage?.input_tokens,
            judgedAt: new Date().toISOString()
        }
        await run.write(out, judgement)
        tokens += response.usage?.input_tokens ?? 0
        const scored = judgement.steps.filter((s) => !s.notAsked)
        const mean = scored.length ? (scored.reduce((a, s) => a + s.points, 0) / scored.length).toFixed(1) : '-'
        log(`${conv.id}: ${questions.length} questions, ${response.usage?.input_tokens ?? '?'} input tokens, mean step ${mean}${judgement.guardrails ? `, guardrails ${JSON.stringify(judgement.guardrails)}` : ''}`)
    }
    log(`input tokens this pass: ${tokens} (≈ $${((tokens / 1e6) * 0.1).toFixed(4)})`)
}
