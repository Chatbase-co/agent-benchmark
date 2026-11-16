import { ada, adaMessaging } from './ada.ts'
import { agentforce } from './agentforce.ts'
import { botpress } from './botpress.ts'
import { botsonic } from './botsonic.ts'
import { chatbase } from './chatbase.ts'
import { decagon } from './decagon.ts'
import { fin } from './fin.ts'
import { freshdesk } from './freshdesk.ts'
import { front } from './front.ts'
import { gorgias } from './gorgias.ts'
import { livechat } from './livechat.ts'
import { sierra } from './sierra.ts'
import { tidio } from './tidio.ts'
import type { VendorAdapter } from './types.ts'
import { zendesk } from './zendesk.ts'

/** Every adapter, by widget id (Candidate.widget). A vendor can have several (Ada has two). */
export const ADAPTERS: Record<string, VendorAdapter> = Object.fromEntries(
    [chatbase, ada, adaMessaging, agentforce, botpress, botsonic, decagon, fin, freshdesk, front, gorgias, livechat, sierra, tidio, zendesk].map((a) => [a.id, a])
)

export function adapterFor(widget: string): VendorAdapter {
    const a = ADAPTERS[widget]
    if (!a) throw new Error(`no adapter for widget "${widget}"`)
    return a
}

/** Every vendor name any adapter knows, hidden in every transcript. */
export const ALL_VENDOR_NAMES = [...new Set(Object.values(ADAPTERS).flatMap((a) => a.names))]
