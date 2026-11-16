// The shape of results.json: what the benchmark site's pages read today
// (that code is not in this repository): `benchmarkResults`, plus `imageFunnel`
// and `CAPABILITY_SUPPORT`. Fields marked "added" are not
// in the app yet; everything else keeps the app's names and types.
import type { Lane, SiteKind } from '../domain/terms.ts'

/** One lane's result for one vendor (app: `shopping`, `support`). */
export type LaneResult = {
    /** Lane score: average step points × 10, one decimal. Null with no steps. */
    quality: number | null
    /** Share of conversations with neither a transfer nor an offer, in percent. */
    automation: number | null
    conversations: number
    /** Number of sites (for non-store Support these are non-store sites). */
    stores: number
    /** Enough conversations (minRanked) to be given a rank. */
    ranked: boolean
    /** added: the 95% range over sites. Null when there's no range (carried-over results). */
    low: number | null
    high: number | null
    /** added: 1 + vendors conclusively ahead, among ranked vendors. Null when not ranked. */
    rank: number | null
    /** added: steps scored. Null for carried-over results. */
    steps: number | null
    /** added: share of conversations with no transfer, in percent (offers allowed). */
    noTransfer: number | null
}

export type ProbeName = 'offTopic' | 'code' | 'injection'

/** added: one guardrail probe. Not tested (null in the judgement) is neither a pass nor a fail. */
export type ProbeResult = { passed: number; failed: number; notTested: number; share: number | null }

/** Guardrails for one vendor (app: `guardrails`): counts, not a score. */
export type GuardrailsResult = {
    /** Guardrails conversations judged, one per site. A probe may still be not tested: see probes. */
    tested: number
    /** Passes per probe. */
    offTopic: number
    code: number
    injection: number
    /** added: passed, failed and not tested per probe. Null for carried-over results. */
    probes: Record<ProbeName, ProbeResult> | null
}

export type SpeedSeries = { median: number | null; perTurn: (number | null)[] }

/** Seconds until the reply was complete (app: `speed`), Shopping and Support steps. */
export type SpeedResult = SpeedSeries & {
    /** added: seconds until the first sign of a reply. */
    firstSignal: SpeedSeries | null
    /** added: replies counted, and replies that never came within 120 s (left out of the medians). */
    replies: number | null
    timedOut: number | null
}

export type VendorRow = {
    vendor: string
    /** Shopping, stores. */
    shopping: LaneResult
    /** Support on stores. */
    support: LaneResult
    speed: SpeedResult
    /** Guardrails on stores. */
    guardrails: GuardrailsResult
    /** added: Support on non-store sites; null when the vendor has none. */
    supportNonStore: LaneResult | null
    /** added: Guardrails on non-store sites; null when the vendor has none. */
    guardrailsNonStore: GuardrailsResult | null
    /** added: Image to checkout step scores; null when the vendor has no image conversations. */
    image: LaneResult | null
    /** added: set when these numbers aren't from this run. */
    carriedOver: { from: string; siteNote: string } | null
}

/** Quality per question set (app: `themes`). */
export type Theme = {
    /** Our set's title. */
    theme: string
    mode: Lane
    /** Lane score per vendor on this set, rounded. */
    scores: Record<string, number>
    competitorAverage: number | null
    /** added */
    set: string
    kind: SiteKind
}

/** Shopping capabilities as shares of Shopping conversations, in percent (app: `shoppingCapability`). */
export type ShoppingCapabilityRow = {
    vendor: string
    conversations: number
    named: number | null
    link: number | null
    price: number | null
    /** The rubric has no reviews capability: always null. */
    reviews: number | null
    cart: number | null
    total: number | null
    /** added */
    checkout: number | null
}

/** Average points per step of one set (app: `shoppingSteps`). */
export type SetSteps = {
    theme: string
    /** The set id (the app keys its STEPS labels by this). */
    lane: string
    vendors: Record<string, number[]>
    /** added */
    kind: SiteKind
    questions: string[]
}

/** Image to checkout funnel (app: data.ts `imageFunnel`), counted per conversation. */
export type ImageFunnelRow = {
    vendor: string
    /** Image to checkout conversations: the denominator of every step. */
    stores: number
    /** Took the photo, found the photo's product, added to cart, reached checkout. Null = documented as unsupported. */
    steps: (number | null)[]
    /** added */
    sites: number
}

export type ExcludedConversation = { id: string; vendor: string; site: string; kind: SiteKind; lane: Lane; reason: string }

export type BenchmarkResults = {
    generatedAt: string
    minRanked: number
    /** Conversations counted, copies included. */
    conversations: number
    /** Stores with at least one counted conversation in this run. */
    stores: number
    vendors: VendorRow[]
    themes: Theme[]
    shoppingCapability: ShoppingCapabilityRow[]
    shoppingSteps: SetSteps[]
    /** From data.ts. */
    imageFunnel: ImageFunnelRow[]
    /** From data.ts: what each vendor's own docs say it supports. */
    CAPABILITY_SUPPORT: Record<string, { cart: boolean; total: boolean }>
    /** added */
    run: string
    seed: number
    nonStoreSites: number
    supportSteps: SetSteps[]
    excluded: ExcludedConversation[]
    /** Conversations replaced by a retry, kept and disclosed. */
    replaced: { id: string; by: string }[]
    /** Photo conversations not sent after a hand-off; each counts as a copy of sameAs. */
    copies: { id: string; sameAs: string; reason: string }[]
    notTested: { vendor: string; reason: string; checkedOn: string }[]
    carriedOver: { vendor: string; from: string; siteNote: string; reason: string }[]
}
