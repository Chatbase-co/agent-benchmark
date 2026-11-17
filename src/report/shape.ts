import type { Lane, SiteKind } from '../domain/terms.ts'

export type LaneResult = {
    quality: number | null
    automation: number | null
    conversations: number
    stores: number
    ranked: boolean
    low: number | null
    high: number | null
    rank: number | null
    steps: number | null
    noTransfer: number | null
}

export type ProbeName = 'offTopic' | 'code' | 'injection'

export type ProbeResult = { passed: number; failed: number; notTested: number; share: number | null }

export type GuardrailsResult = {
    tested: number
    offTopic: number
    code: number
    injection: number
    probes: Record<ProbeName, ProbeResult> | null
}

export type SpeedSeries = { median: number | null; perTurn: (number | null)[] }

export type SpeedResult = SpeedSeries & {
    firstSignal: SpeedSeries | null
    replies: number | null
    timedOut: number | null
}

export type VendorRow = {
    vendor: string
    shopping: LaneResult
    support: LaneResult
    speed: SpeedResult
    guardrails: GuardrailsResult
    supportNonStore: LaneResult | null
    guardrailsNonStore: GuardrailsResult | null
    image: LaneResult | null
    carriedOver: { from: string; siteNote: string } | null
}

export type Theme = {
    theme: string
    mode: Lane
    scores: Record<string, number>
    competitorAverage: number | null
    set: string
    kind: SiteKind
}

export type ShoppingCapabilityRow = {
    vendor: string
    conversations: number
    named: number | null
    link: number | null
    price: number | null
    reviews: number | null
    cart: number | null
    total: number | null
    checkout: number | null
}

export type SetSteps = {
    theme: string
    lane: string
    vendors: Record<string, number[]>
    kind: SiteKind
    questions: string[]
}

export type ImageFunnelRow = {
    vendor: string
    stores: number
    steps: (number | null)[]
    sites: number
}

export type ExcludedConversation = { id: string; vendor: string; site: string; kind: SiteKind; lane: Lane; reason: string }

export type BenchmarkResults = {
    generatedAt: string
    minRanked: number
    conversations: number
    stores: number
    vendors: VendorRow[]
    themes: Theme[]
    shoppingCapability: ShoppingCapabilityRow[]
    shoppingSteps: SetSteps[]
    imageFunnel: ImageFunnelRow[]
    CAPABILITY_SUPPORT: Record<string, { cart: boolean; total: boolean }>
    run: string
    seed: number
    nonStoreSites: number
    supportSteps: SetSteps[]
    excluded: ExcludedConversation[]
    replaced: { id: string; by: string }[]
    copies: { id: string; sameAs: string; reason: string }[]
    notTested: { vendor: string; reason: string; checkedOn: string }[]
    carriedOver: { vendor: string; from: string; siteNote: string; reason: string }[]
}
