import { z } from 'zod'
import { ProfileAnswer } from '../domain/sets.ts'

const Sheet = z.object({ basedOn: z.string(), facts: z.array(ProfileAnswer).min(1).max(8) })
export type ShopperSheet = z.infer<typeof Sheet>

let cache: Record<string, ShopperSheet> | undefined

export async function shopperSheets(): Promise<Record<string, ShopperSheet>> {
    if (cache) return cache
    const out: Record<string, ShopperSheet> = {}
    const dir = Bun.fileURLToPath(new URL('../../stores/shopper-sheets/', import.meta.url))
    try {
        for await (const f of new Bun.Glob('*.json').scan({ cwd: dir })) Object.assign(out, z.record(z.string(), Sheet).parse(await Bun.file(`${dir}/${f}`).json()))
    } catch {
    }
    cache = out
    return out
}

export async function sheetFor(site: string): Promise<ProfileAnswer[]> {
    return ((await shopperSheets())[site]?.facts ?? []).map((f) => ({ ...f, id: `sheet:${f.id}` }))
}
