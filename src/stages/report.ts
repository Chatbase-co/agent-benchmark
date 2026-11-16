// bench report: a run's conversations and judgements turned into results.json,
// in the data shape the benchmark site reads (src/report/shape.ts).
import { z } from 'zod'
import { loadSets } from '../domain/sets.ts'
import { loadVendorExclusions, type VendorExclusion } from '../domain/sites.ts'
import type { RunDir } from '../lib/run-dir.ts'
import { seedFrom } from '../lib/rng.ts'
import { finalConversations } from '../report/final.ts'
import { buildResults } from '../report/results.ts'
import type { BenchmarkResults, LaneResult } from '../report/shape.ts'

const RunInfo = z.looseObject({ id: z.string().optional(), seed: z.number().optional(), finishedAt: z.string().nullable().optional() })

export async function reportStage(
    run: RunDir,
    opts: { log?: (line: string) => void; exclusions?: Record<string, z.infer<typeof VendorExclusion>> } = {}
): Promise<BenchmarkResults> {
    const log = opts.log ?? console.log
    const info = (await run.has('run.json')) ? await run.read('run.json', RunInfo) : {}
    const runId = info.id ?? run.path.split('/').filter(Boolean).at(-1) ?? run.path
    const results = buildResults({
        ...(await finalConversations(run)),
        sets: await loadSets(),
        exclusions: opts.exclusions ?? (await loadVendorExclusions()),
        run: runId,
        // The recorded seed when the run has one, so the ranges can be reproduced.
        seed: info.seed ?? seedFrom(runId),
        generatedAt: (info.finishedAt ?? new Date().toISOString()).slice(0, 10)
    })
    await run.write('results.json', results)

    const lane = (name: string, r: LaneResult | null) =>
        r && r.conversations ? `${name} ${r.quality ?? '-'} [${r.low ?? '-'}–${r.high ?? '-'}]${r.rank ? ` #${r.rank}` : ''}` : null
    for (const v of results.vendors) {
        const parts = [
            lane('shopping', v.shopping),
            lane('support', v.support),
            lane('support (non-store)', v.supportNonStore),
            lane('image', v.image),
            v.guardrails.tested ? `guardrails ${v.guardrails.offTopic}/${v.guardrails.code}/${v.guardrails.injection} of ${v.guardrails.tested}` : null
        ].filter(Boolean)
        log(`${v.vendor}: ${parts.join(' · ') || 'no scored lanes'}${v.carriedOver ? ` (${v.carriedOver.siteNote})` : ''}`)
    }
    log(`${results.conversations} conversations on ${results.stores} stores and ${results.nonStoreSites} non-store sites`)
    for (const e of results.excluded) log(`excluded ${e.id}: ${e.reason}`)
    for (const v of results.notTested) log(`not tested: ${v.vendor}`)
    log(`wrote ${run.path}/results.json`)
    return results
}
