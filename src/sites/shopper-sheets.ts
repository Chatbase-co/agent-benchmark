// Shopper sheets: 4–6 fixed facts per site that a shopper for its product type
// would know (the dog's age, the printer model), written blind to vendor.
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
        // no sheets yet
    }
    cache = out
    return out
}

/** A site's facts, with ids prefixed so they never clash with the general profile. */
export async function sheetFor(site: string): Promise<ProfileAnswer[]> {
    return ((await shopperSheets())[site]?.facts ?? []).map((f) => ({ ...f, id: `sheet:${f.id}` }))
}
