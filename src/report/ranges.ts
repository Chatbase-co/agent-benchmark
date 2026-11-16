// Lane scores with 95% ranges, and ranks that only separate vendors whose
// ranges don't overlap. Sites are redrawn, not single conversations: steps on
// one site share its setup, so they succeed and fail together.
import { seededRandom } from '../lib/rng.ts'

/** One site's step points in one lane. */
export type SiteSteps = { site: string; points: number[] }

export type Range = { score: number; low: number; high: number; sites: number; steps: number }

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

/** Lane score = average step points × 10, over every step on every site. */
export function laneScore(sites: readonly SiteSteps[]): number {
    const all = sites.flatMap((s) => s.points)
    return all.length ? mean(all) * 10 : Number.NaN
}

/** Percentile bootstrap over sites. */
export function bootstrapRange(sites: readonly SiteSteps[], seed: number, draws = 2000): Range {
    const steps = sites.reduce((n, s) => n + s.points.length, 0)
    const score = laneScore(sites)
    if (sites.length === 0) return { score, low: Number.NaN, high: Number.NaN, sites: 0, steps }
    const random = seededRandom(seed)
    const scores: number[] = []
    for (let d = 0; d < draws; d++) {
        const sample: SiteSteps[] = []
        for (let i = 0; i < sites.length; i++) sample.push(sites[Math.floor(random() * sites.length)] as SiteSteps)
        scores.push(laneScore(sample))
    }
    scores.sort((a, b) => a - b)
    const at = (q: number) => scores[Math.min(scores.length - 1, Math.max(0, Math.round(q * (scores.length - 1))))] as number
    return { score, low: at(0.025), high: at(0.975), sites: sites.length, steps }
}

/** Conclusive when the two ranges don't overlap; otherwise a tie. */
export function compare(a: Range, b: Range): 'ahead' | 'behind' | 'tie' {
    if (a.low > b.high) return 'ahead'
    if (a.high < b.low) return 'behind'
    return 'tie'
}

/**
 * Rank = 1 + the number of vendors conclusively ahead. Vendors whose ranges
 * overlap share a rank, so "tied 2nd" falls out naturally.
 */
export function ranks<K extends string>(ranges: Record<K, Range>): Record<K, number> {
    const keys = Object.keys(ranges) as K[]
    const out = {} as Record<K, number>
    for (const k of keys) out[k] = 1 + keys.filter((j) => j !== k && compare(ranges[j], ranges[k]) === 'ahead').length
    return out
}
