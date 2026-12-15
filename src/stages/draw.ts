import { z } from 'zod'
import { loadSites } from '../domain/sites.ts'
import type { RunDir } from '../lib/run-dir.ts'
import { draw } from '../sites/draw.ts'

const VerifyFile = z.object({
    checkedAt: z.string().optional(),
    results: z.array(z.object({ site: z.string(), lang: z.string().nullable(), chatOpened: z.boolean() }))
})

export async function drawStage(run: RunDir, opts: { perVendor: number; seed: number; verified: string[]; log?: (line: string) => void }) {
    const log = opts.log ?? console.log
    const latest = new Map<string, { lang: string | null; chatOpened: boolean; at: string }>()
    for (const path of opts.verified) {
        const file = VerifyFile.parse(await Bun.file(path.endsWith(".json") ? path : `${path}/verify.json`).json())
        const at = file.checkedAt ?? ''
        for (const r of file.results) if ((latest.get(r.site)?.at ?? '') <= at) latest.set(r.site, { ...r, at })
    }
    const { sites } = await loadSites()
    const usable = sites.filter((s) => {
        const v = latest.get(s.key)
        return s.productType.status === 'ok' && v?.chatOpened && (v.lang === null || v.lang.toLowerCase().startsWith('en'))
    })
    const result = draw(usable, opts.seed, opts.perVendor)
    await run.write('draw.json', { ...result, verified: opts.verified, drawnAt: new Date().toISOString() })
    for (const s of result.short) log(`short: ${s.vendor} ${s.kind} has ${s.eligible} usable site(s)`)
    log(`${result.drawn.length} sites drawn (seed ${opts.seed}, up to ${opts.perVendor} per vendor and kind)`)
    log(result.drawn.map((s) => s.key).join(','))
    return result
}
