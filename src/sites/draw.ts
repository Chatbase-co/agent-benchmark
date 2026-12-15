import { seedFrom, seededRandom, shuffled } from '../lib/rng.ts'
import type { SiteKind, Vendor } from '../domain/terms.ts'

export type Drawable = { key: string; vendor: Vendor; kind: SiteKind }

export type DrawResult = {
    seed: number
    perVendor: number
    drawn: Drawable[]
    short: { vendor: Vendor; kind: SiteKind; eligible: number }[]
}

export function draw(eligible: readonly Drawable[], seed: number, perVendor = 6): DrawResult {
    const sorted = [...eligible].sort((a, b) => a.key.localeCompare(b.key))
    const groups = new Map<string, Drawable[]>()
    for (const s of sorted) {
        const id = `${s.vendor}|${s.kind}`
        groups.set(id, [...(groups.get(id) ?? []), s])
    }
    const drawn: Drawable[] = []
    const short: DrawResult['short'] = []
    for (const id of [...groups.keys()].sort()) {
        const group = groups.get(id) ?? []
        const first = group[0]
        if (!first) continue
        if (group.length < perVendor) short.push({ vendor: first.vendor, kind: first.kind, eligible: group.length })
        drawn.push(...shuffled(group, seededRandom(seedFrom(`${seed}|${id}`))).slice(0, perVendor))
    }
    return { seed, perVendor, drawn, short }
}
