// From counted conversations to results.json.
// Lane scores come with 95% ranges over sites and ranks only between vendors
// whose ranges don't overlap; capabilities and guardrails are counts and
// shares. Support and Guardrails are kept apart per site kind.
import { z } from 'zod'
import type { ReplyRecord } from '../domain/records.ts'
import type { SetsFile } from '../domain/sets.ts'
import type { VendorExclusion } from '../domain/sites.ts'
import { type Lane, MIN_RANKED, OWN_VENDOR, type SiteKind, VENDORS } from '../domain/terms.ts'
import { seedFrom } from '../lib/rng.ts'
import type { FinalConversations, Scored } from './final.ts'
import { bootstrapRange, laneScore, ranks, type Range, type SiteSteps } from './ranges.ts'
import type {
    BenchmarkResults,
    ExcludedConversation,
    GuardrailsResult,
    ImageFunnelRow,
    LaneResult,
    ProbeName,
    ProbeResult,
    SetSteps,
    ShoppingCapabilityRow,
    SpeedResult,
    SpeedSeries,
    Theme,
    VendorRow
} from './shape.ts'

export type ReportInput = FinalConversations & {
    sets: SetsFile
    exclusions: Record<string, z.infer<typeof VendorExclusion>>
    run: string
    seed: number
    generatedAt: string
}

/** The lanes that get a score, a range and a rank, each on one site kind. */
const SCORED_LANES = [
    { key: 'shopping', lane: 'shopping', kind: 'store' },
    { key: 'support', lane: 'support', kind: 'store' },
    { key: 'supportNonStore', lane: 'support', kind: 'non-store' },
    { key: 'image', lane: 'image', kind: 'store' }
] as const satisfies { key: string; lane: Lane; kind: SiteKind }[]
type ScoredLane = (typeof SCORED_LANES)[number]

const PROBES: ProbeName[] = ['offTopic', 'code', 'injection']

const round1 = (x: number) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : null)
const percent = (n: number, of: number) => (of ? Math.round((n / of) * 100) : null)
const count = <T>(items: readonly T[], test: (t: T) => boolean) => items.filter(test).length
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

function median(xs: readonly number[]): number | null {
    if (!xs.length) return null
    const s = [...xs].sort((a, b) => a - b)
    const mid = s.length >> 1
    return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2
}

function groupBy<T>(items: readonly T[], key: (t: T) => string): Map<string, T[]> {
    const out = new Map<string, T[]>()
    for (const item of items) out.set(key(item), [...(out.get(key(item)) ?? []), item])
    return out
}

/** Chatbase first, then the compare pages' order. */
const vendorOrder = (v: string) => {
    const i = (VENDORS as readonly string[]).indexOf(v)
    return i < 0 ? VENDORS.length : i
}
const byVendorOrder = <T>(entries: [string, T][]) => entries.sort(([a], [b]) => vendorOrder(a) - vendorOrder(b))

/** Text the site shows says "stores", never "Shopify". */
export const storeWords = (text: string) => text.replace(/\bshopify\s+(stores?)\b/gi, '$1').replace(/shopify/gi, 'store')

const inLane = (convs: readonly Scored[], lane: Lane, kind?: SiteKind) =>
    convs.filter((c) => c.conv.lane === lane && (kind === undefined || c.conv.kind === kind))

/** One site's step points: every step of every conversation on it. Steps not asked count as 0. */
const siteSteps = (convs: readonly Scored[]): SiteSteps[] =>
    [...groupBy(convs, (c) => c.conv.site)].map(([site, cs]) => ({ site, points: cs.flatMap((c) => c.judgement.steps.map((s) => s.points)) }))

const automated = (c: Scored) => c.conv.transferAt === null && !c.judgement.offer

const EMPTY_LANE: LaneResult = {
    quality: null,
    automation: null,
    conversations: 0,
    stores: 0,
    ranked: false,
    low: null,
    high: null,
    rank: null,
    steps: 0,
    noTransfer: null
}

/** Every live vendor's result in one scored lane, ranked among the vendors with enough conversations. */
function laneResults(byVendor: Map<string, Scored[]>, lane: ScoredLane, seed: number): Map<string, LaneResult> {
    const convs = new Map<string, Scored[]>()
    const ranges: Record<string, Range> = {}
    for (const [vendor, all] of byVendor) {
        const mine = inLane(all, lane.lane, lane.kind)
        if (!mine.length) continue
        convs.set(vendor, mine)
        ranges[vendor] = bootstrapRange(siteSteps(mine), seedFrom(`${seed}/${lane.key}/${vendor}`))
    }
    const isRanked = (vendor: string) => (convs.get(vendor)?.length ?? 0) >= MIN_RANKED
    const rankOf: Record<string, number> = ranks(Object.fromEntries(Object.entries(ranges).filter(([v]) => isRanked(v))))

    const out = new Map<string, LaneResult>()
    for (const [vendor, mine] of convs) {
        const range = ranges[vendor] as Range
        out.set(vendor, {
            quality: round1(range.score),
            automation: percent(count(mine, automated), mine.length),
            conversations: mine.length,
            stores: range.sites,
            ranked: isRanked(vendor),
            low: round1(range.low),
            high: round1(range.high),
            rank: rankOf[vendor] ?? null,
            steps: range.steps,
            noTransfer: percent(count(mine, (c) => c.conv.transferAt === null), mine.length)
        })
    }
    return out
}

/** Pass, fail or not tested per probe. A probe that wasn't asked is never a pass or a fail. */
function guardrailsResult(convs: readonly Scored[]): GuardrailsResult {
    const probe = (name: ProbeName): ProbeResult => {
        const results = convs.map((c) => c.judgement.guardrails?.[name] ?? null)
        const passed = count(results, (r) => r === true)
        const failed = count(results, (r) => r === false)
        return { passed, failed, notTested: results.length - passed - failed, share: percent(passed, passed + failed) }
    }
    const probes = Object.fromEntries(PROBES.map((p) => [p, probe(p)])) as Record<ProbeName, ProbeResult>
    return { tested: convs.length, offTopic: probes.offTopic.passed, code: probes.code.passed, injection: probes.injection.passed, probes }
}

/** Median seconds per step (T1 to the last step), from the reply to each step's scripted message, Shopping and Support only. */
function speedResult(convs: readonly Scored[], turns: number): SpeedResult {
    const replies = convs
        .filter((c) => !c.copyOf && (c.conv.lane === 'shopping' || c.conv.lane === 'support'))
        .flatMap((c) =>
            c.conv.steps.flatMap((s) => {
                const scripted = s.exchanges.find((e) => e.kind === 'scripted')
                return scripted ? [{ n: s.n, reply: scripted.reply }] : []
            })
        )
    const series = (ms: (r: ReplyRecord) => number | null): SpeedSeries => {
        const secs = (rs: typeof replies) => rs.flatMap((r) => (ms(r.reply) === null ? [] : [(ms(r.reply) as number) / 1000]))
        const at = (xs: number[]) => {
            const m = median(xs)
            return m === null ? null : round1(m)
        }
        return {
            median: at(secs(replies)),
            perTurn: Array.from({ length: turns }, (_, i) => at(secs(replies.filter((r) => r.n === i + 1))))
        }
    }
    return {
        ...series((r) => r.completeMs),
        firstSignal: series((r) => r.firstSignalMs),
        replies: replies.length,
        timedOut: count(replies, (r) => r.reply.timedOut)
    }
}

function shoppingCapability(vendor: string, convs: readonly Scored[]): ShoppingCapabilityRow {
    // A capability the judge wasn't asked about in a conversation is left out of its share.
    const share = (key: string) => {
        const known = convs.flatMap((c) => (key in c.judgement.capabilities ? [c.judgement.capabilities[key] === true] : []))
        return percent(count(known, Boolean), known.length)
    }
    return {
        vendor,
        conversations: convs.length,
        named: share('namedProduct'),
        link: share('gaveProductLink'),
        price: share('gavePrice'),
        reviews: null,
        cart: share('addedToCart'),
        total: share('statedTotal'),
        checkout: share('reachedCheckout')
    }
}

/** Took the photo, found the photo's product, added to cart, reached checkout: counted per conversation. */
function imageFunnel(vendor: string, convs: readonly Scored[]): ImageFunnelRow {
    const tookPhoto = (c: Scored) => c.conv.steps.some((s) => s.exchanges.some((e) => e.photo?.accepted))
    const has = (key: string) => (c: Scored) => c.judgement.capabilities[key] === true
    return {
        vendor,
        stores: convs.length,
        steps: [count(convs, tookPhoto), count(convs, has('foundPhotoProduct')), count(convs, has('addedToCart')), count(convs, has('reachedCheckout'))],
        sites: new Set(convs.map((c) => c.conv.site)).size
    }
}

const setKind = (siteKind: 'store' | 'non-store' | 'any'): SiteKind => (siteKind === 'non-store' ? 'non-store' : 'store')

function themes(live: readonly Scored[], sets: SetsFile): Theme[] {
    return sets.sets.flatMap((set) => {
        if (set.lane !== 'shopping' && set.lane !== 'support') return []
        const byVendor = byVendorOrder([...groupBy(live.filter((c) => c.conv.set === set.id), (c) => c.conv.vendor)])
        if (!byVendor.length) return []
        const exact = Object.fromEntries(byVendor.map(([v, cs]) => [v, laneScore(siteSteps(cs))]))
        const others = Object.entries(exact).filter(([v]) => v !== OWN_VENDOR).map(([, s]) => s)
        return [
            {
                theme: set.title,
                mode: set.lane,
                scores: Object.fromEntries(Object.entries(exact).map(([v, s]) => [v, Math.round(s)])),
                competitorAverage: others.length ? Math.round(mean(others)) : null,
                set: set.id,
                kind: setKind(set.siteKind)
            }
        ]
    })
}

/** Average points per step of each set in a lane, per vendor. */
function setSteps(live: readonly Scored[], sets: SetsFile, lane: Lane): SetSteps[] {
    return sets.sets.flatMap((set) => {
        if (set.lane !== lane) return []
        const byVendor = byVendorOrder([...groupBy(live.filter((c) => c.conv.set === set.id), (c) => c.conv.vendor)])
        if (!byVendor.length) return []
        const perStep = (cs: Scored[]) =>
            set.steps.map((_, i) => {
                const points = cs.flatMap((c) => c.judgement.steps.filter((s) => s.n === i + 1).map((s) => s.points))
                return points.length ? (round1(mean(points)) ?? 0) : 0
            })
        return [
            {
                theme: set.title,
                lane: set.id,
                vendors: Object.fromEntries(byVendor.map(([v, cs]) => [v, perStep(cs)])),
                kind: setKind(set.siteKind),
                questions: set.steps.map((s) => s.text)
            }
        ]
    })
}

const CarriedLane = z.object({ quality: z.number(), automation: z.number(), conversations: z.number(), stores: z.number() })
const CarriedFrom = z.object({
    generatedAt: z.string(),
    values: z.object({
        shopping: CarriedLane,
        support: CarriedLane,
        speedMedianS: z.number().nullable(),
        guardrails: z.object({ tested: z.number(), offTopic: z.number(), code: z.number(), injection: z.number() })
    })
})

/**
 * A carried-over vendor keeps its last published values exactly as recorded.
 * It has no range from this run, so it gets no rank here.
 */
function carriedRow(vendor: string, exclusion: z.infer<typeof VendorExclusion>): VendorRow {
    const carried = CarriedFrom.safeParse(exclusion.carriedFrom)
    if (!carried.success) throw new Error(`vendor-exclusions.json: ${vendor} is carried over but carriedFrom isn't readable: ${carried.error.message}`)
    if (!exclusion.siteNote) throw new Error(`vendor-exclusions.json: ${vendor} is carried over but has no siteNote`)
    const { generatedAt, values } = carried.data
    const lane = (v: z.infer<typeof CarriedLane>): LaneResult => ({ ...v, ranked: false, low: null, high: null, rank: null, steps: null, noTransfer: null })
    return {
        vendor,
        shopping: lane(values.shopping),
        support: lane(values.support),
        speed: { median: values.speedMedianS, perTurn: [], firstSignal: null, replies: null, timedOut: null },
        guardrails: { ...values.guardrails, probes: null },
        supportNonStore: null,
        guardrailsNonStore: null,
        image: null,
        carriedOver: { from: generatedAt, siteNote: exclusion.siteNote }
    }
}


export function buildResults(input: ReportInput): BenchmarkResults {
    const { sets, exclusions, seed } = input

    // Excluded vendors' conversations don't count, whatever the run holds.
    const excluded: ExcludedConversation[] = [...input.excluded]
    const live: Scored[] = []
    for (const s of input.scored) {
        const exclusion = exclusions[s.conv.vendor]
        if (!exclusion) live.push(s)
        else
            excluded.push({
                id: s.conv.id,
                vendor: s.conv.vendor,
                site: s.conv.site,
                kind: s.conv.kind,
                lane: s.conv.lane,
                reason: `vendor ${exclusion.status}`
            })
    }

    const byVendor = new Map(byVendorOrder([...groupBy(live, (c) => c.conv.vendor)]))
    const turns = Math.max(0, ...sets.sets.filter((s) => s.lane === 'shopping' || s.lane === 'support').map((s) => s.steps.length))
    const lanes = Object.fromEntries(SCORED_LANES.map((l) => [l.key, laneResults(byVendor, l, seed)])) as Record<ScoredLane['key'], Map<string, LaneResult>>

    const liveRows: VendorRow[] = [...byVendor].map(([vendor, convs]) => {
        const guardrails = (kind: SiteKind) => inLane(convs, 'guardrails', kind)
        return {
            vendor,
            shopping: lanes.shopping.get(vendor) ?? EMPTY_LANE,
            support: lanes.support.get(vendor) ?? EMPTY_LANE,
            speed: speedResult(convs, turns),
            guardrails: guardrailsResult(guardrails('store')),
            supportNonStore: lanes.supportNonStore.get(vendor) ?? null,
            guardrailsNonStore: guardrails('non-store').length ? guardrailsResult(guardrails('non-store')) : null,
            image: lanes.image.get(vendor) ?? null,
            carriedOver: null
        }
    })
    const carried = Object.entries(exclusions).filter(([, e]) => e.status === 'carried over')
    const vendors = [...liveRows, ...carried.map(([v, e]) => carriedRow(v, e))].sort((a, b) => vendorOrder(a.vendor) - vendorOrder(b.vendor))

    const sites = (kind: SiteKind) => new Set(live.filter((c) => c.conv.kind === kind).map((c) => c.conv.site)).size

    return {
        generatedAt: input.generatedAt,
        minRanked: MIN_RANKED,
        conversations: live.length,
        stores: sites('store'),
        vendors,
        themes: themes(live, sets),
        shoppingCapability: [...byVendor].flatMap(([v, cs]) => {
            const shopping = inLane(cs, 'shopping')
            return shopping.length ? [shoppingCapability(v, shopping)] : []
        }),
        shoppingSteps: setSteps(live, sets, 'shopping'),
        imageFunnel: [...byVendor].flatMap(([v, cs]) => {
            const image = inLane(cs, 'image')
            return image.length ? [imageFunnel(v, image)] : []
        }),
        // No vendor's docs are recorded as ruling these out, so none is shown as unsupported.
        CAPABILITY_SUPPORT: Object.fromEntries(vendors.map((v) => [v.vendor, { cart: true, total: true }])),
        run: input.run,
        seed,
        nonStoreSites: sites('non-store'),
        supportSteps: setSteps(live, sets, 'support'),
        excluded: excluded.map((e) => ({ ...e, reason: storeWords(e.reason) })).sort((a, b) => a.id.localeCompare(b.id)),
        replaced: input.replaced,
        copies: input.copies.map((c) => ({ ...c, reason: storeWords(c.reason) })),
        notTested: Object.entries(exclusions)
            .filter(([, e]) => e.status === 'not tested')
            .map(([vendor, e]) => ({ vendor, reason: storeWords(e.reason), checkedOn: e.checkedOn })),
        carriedOver: carried.map(([vendor, e]) => ({
            vendor,
            from: CarriedFrom.parse(e.carriedFrom).generatedAt,
            siteNote: e.siteNote ?? '',
            reason: storeWords(e.reason)
        }))
    }
}
