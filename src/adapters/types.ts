// A vendor adapter knows one vendor's chat widget: how to find it, open it,
// send a message and read the messages back. Everything else (waiting for a
// reply, timing, profile answers, cart checks, scoring) is shared.
import type { Frame, Locator, Page } from 'playwright'
import type { Site } from '../domain/sites.ts'
import type { Vendor } from '../domain/terms.ts'
import type { Intent } from './topics.ts'

/** Something the agent showed instead of writing: a product tile, price, badge, button. */
export type Card = { title: string; price?: string; badge?: string; button?: string; href?: string; image?: string }

export type ChatMessage = {
    role: 'shopper' | 'agent' | 'system'
    text: string
    cards: Card[]
    links: string[]
}

/** An open chat on one page. */
export interface Widget {
    /** Every message currently in the chat, oldest first. */
    messages(): Promise<ChatMessage[]>
    /** Bring the text box back if the widget hid it (e.g. a "Did that help?" prompt). Runs before the messages are counted. */
    prepare?(): Promise<void>
    send(text: string): Promise<void>
    /** Attach a photo; resolves false if the chat has no way to take one. */
    attach(file: string): Promise<boolean>
    /** The agent is still working: typing indicator, loading state or a disabled input. */
    busy(): Promise<boolean>
    /** The element a screenshot of the chat should show. */
    view: Locator
    /** The widget's own branding (header, avatar, "powered by"), masked for blind judging. */
    brand: Locator[]
    /** The frame the chat lives in (the page itself when there's no iframe). */
    frame: Frame | Page
}

/** Something a vendor's own published pages say its agent can or can't do. */
export type DocumentedCapability = { claim: string; url: string }

export interface VendorAdapter {
    /** Matches Candidate.widget. */
    id: string
    vendor: Vendor
    /** Does this page's HTML load this vendor's widget? Used by bench verify. */
    detects(html: string): boolean
    /** Open the chat. The intent (lane and first message) picks the topic when a widget opens on a menu. */
    open(page: Page, site: Site, intent?: Intent): Promise<Widget>
    /** Words that reveal the vendor in a transcript, hidden for blind judging. */
    names: string[]
    /** Wait this long without changes before a reply counts as complete (default 3 s). */
    quietMs?: number
    /** A system message that says a person has taken over. */
    isTransfer?(message: ChatMessage): boolean
    documented: DocumentedCapability[]
}
