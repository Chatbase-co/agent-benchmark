// The words of the domain.
import { z } from 'zod'

export const LANES = ['shopping', 'support', 'image', 'guardrails'] as const
export const Lane = z.enum(LANES)
export type Lane = z.infer<typeof Lane>

export const SITE_KINDS = ['store', 'non-store'] as const
export const SiteKind = z.enum(SITE_KINDS)
export type SiteKind = z.infer<typeof SiteKind>

/** Display names, as the app's compare pages spell them. Chatbase first. */
export const VENDORS = [
    'Chatbase',
    'Ada',
    'Agentforce',
    'Botpress',
    'Botsonic',
    'Decagon',
    'Fin',
    'Freshdesk',
    'Front',
    'Gorgias',
    'LiveChat',
    'Sierra',
    'Tidio',
    'Zendesk'
] as const
export const Vendor = z.enum(VENDORS)
export type Vendor = z.infer<typeof Vendor>

export const OWN_VENDOR: Vendor = 'Chatbase'

/** Lanes that need a cart run only on stores. */
export const lanesFor = (kind: SiteKind): Lane[] =>
    kind === 'store' ? ['shopping', 'support', 'image', 'guardrails'] : ['support', 'guardrails']

/** A vendor needs this many conversations in a lane to be ranked there. */
export const MIN_RANKED = 9
