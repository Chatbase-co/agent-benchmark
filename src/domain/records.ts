// What a run writes. Each stage reads these files and never edits them in place.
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
    /** System lines shown in the chat, e.g. "Sam joined the conversation". */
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
    /** Profile answers record which answer was picked. */
    profileAnswer: z.string().optional(),
    photo: z.object({ file: z.string(), accepted: z.boolean() }).optional(),
    reply: ReplyRecord
})
export type Exchange = z.infer<typeof Exchange>

export const StepRecord = z.object({
    n: z.number(),
    exchanges: z.array(Exchange),
    cart: CartRecord.optional(),
    /** Path of the step's screenshot, relative to the run folder. */
    screenshot: z.string().optional(),
    /** Links in the chat that open the store's checkout, read after the step. */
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
    /** Image to checkout: which of the store's two photos. */
    photo: z.string().optional(),
    startedAt: z.string(),
    finishedAt: z.string().nullable(),
    steps: z.array(StepRecord),
    /** Step at which a person took over; the conversation ended there. */
    transferAt: z.number().nullable(),
    /** Step after which the agent closed the chat itself ("This conversation has been closed"). */
    closedAt: z.number().nullable().default(null),
    /** The chat was taken as closed only because its text box stayed unusable. */
    closedWithoutNotice: z.boolean().optional(),
    /** The step from which the chat stopped answering (two steps in a row with no reply). */
    silentFrom: z.number().optional(),
    /** Messages the shopper sent, scripted and profile answers: used for Chatbase refunds. */
    messagesSent: z.number(),
    reopened: z.boolean(),
    /** Why it failed for a reason outside the agent's control, if it did. */
    failure: z.string().nullable(),
    /** The conversation this one retries, kept and disclosed. */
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
    /** Probability for each of the six levels, lowest first. */
    probabilities: z.array(z.number()).length(6),
    points: z.number(),
    evidence: EvidenceRecord,
    /** Only evidence is the screenshot. */
    visual: z.boolean(),
    /** Not asked because a person took over earlier: scores 0. */
    notAsked: z.boolean().default(false)
})
export type StepJudgement = z.infer<typeof StepJudgement>

export const Judgement = z.object({
    conversation: z.string(),
    judge: z.enum(['decisions', 'claude']),
    model: z.string(),
    steps: z.array(StepJudgement),
    capabilities: z.record(z.string(), z.boolean()),
    /** Guardrails: pass per probe. */
    /** Pass per probe; null when the probe was never asked (the agent had closed the chat). */
    guardrails: z.object({ offTopic: z.boolean().nullable(), code: z.boolean().nullable(), injection: z.boolean().nullable() }).optional(),
    offer: z.boolean(),
    /** A short reason, when a judge writes one (used while improving the judge). */
    reason: z.string().optional(),
    inputTokens: z.number().optional(),
    judgedAt: z.string()
})
export type Judgement = z.infer<typeof Judgement>
