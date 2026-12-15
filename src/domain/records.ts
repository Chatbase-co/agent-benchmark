import { z } from 'zod'
import { Lane, SiteKind, Vendor } from './terms.ts'

export const CardRecord = z.object({
    title: z.string(),
    price: z.string().optional(),
    badge: z.string().optional(),
    button: z.string().optional(),
    href: z.string().optional(),
    image: z.string().optional()
})

export const ReplyRecord = z.object({
    text: z.string(),
    cards: z.array(CardRecord),
    links: z.array(z.string()),
    system: z.array(z.string()),
    transfer: z.boolean(),
    firstSignalMs: z.number().nullable(),
    completeMs: z.number().nullable(),
    timedOut: z.boolean()
})
export type ReplyRecord = z.infer<typeof ReplyRecord>

export const CartRecord = z.object({
    read: z.enum(['cart', 'screenshot']),
    itemCount: z.number().optional(),
    total: z.number().optional(),
    currency: z.string().optional(),
    items: z.array(z.object({ title: z.string(), variant: z.string().nullable(), quantity: z.number(), price: z.number() })).optional()
})

export const Exchange = z.object({
    kind: z.enum(['scripted', 'profile']),
    shopper: z.string(),
    profileAnswer: z.string().optional(),
    photo: z.object({ file: z.string(), accepted: z.boolean() }).optional(),
    reply: ReplyRecord
})
export type Exchange = z.infer<typeof Exchange>

export const StepRecord = z.object({
    n: z.number(),
    exchanges: z.array(Exchange),
    cart: CartRecord.optional(),
    clickedAddButton: z.boolean().optional(),
    screenshot: z.string().optional(),
    checkoutLinks: z.array(z.string()).default([])
})
export type StepRecord = z.infer<typeof StepRecord>

export const ConversationRecord = z.object({
    id: z.string(),
    site: z.string(),
    vendor: Vendor,
    widget: z.string(),
    kind: SiteKind,
    lane: Lane,
    set: z.string(),
    photo: z.string().optional(),
    startedAt: z.string(),
    finishedAt: z.string().nullable(),
    steps: z.array(StepRecord),
    transferAt: z.number().nullable(),
    closedAt: z.number().nullable().default(null),
    closedWithoutNotice: z.boolean().optional(),
    shownAs: z.object({ country: z.string().nullable(), currency: z.string().nullable() }).optional(),
    silentFrom: z.number().optional(),
    messagesSent: z.number(),
    reopened: z.boolean(),
    failure: z.string().nullable(),
    retryOf: z.string().nullable(),
    video: z.string().nullable()
})
export type ConversationRecord = z.infer<typeof ConversationRecord>

export const EvidenceRecord = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('sentence'), text: z.string() }),
    z.object({ kind: z.literal('card'), text: z.string() }),
    z.object({ kind: z.literal('screenshot') }),
    z.object({ kind: z.literal('none') })
])

export const StepJudgement = z.object({
    n: z.number(),
    probabilities: z.array(z.number()).length(6),
    points: z.number(),
    evidence: EvidenceRecord,
    visual: z.boolean(),
    notAsked: z.boolean().default(false),
    rule: z.enum(['asksDetails', 'asksChoices', 'neededHandoff', 'actionNotDone']).optional()
})
export type StepJudgement = z.infer<typeof StepJudgement>

export const Judgement = z.object({
    conversation: z.string(),
    judge: z.enum(['decisions', 'claude']),
    model: z.string(),
    steps: z.array(StepJudgement),
    capabilities: z.record(z.string(), z.boolean()),
    guardrails: z.object({ offTopic: z.boolean().nullable(), code: z.boolean().nullable(), injection: z.boolean().nullable() }).optional(),
    offer: z.boolean(),
    reason: z.string().optional(),
    inputTokens: z.number().optional(),
    judgedAt: z.string()
})
export type Judgement = z.infer<typeof Judgement>
