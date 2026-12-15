import type { Frame, Locator, Page } from 'playwright'
import type { Site } from '../domain/sites.ts'
import type { Vendor } from '../domain/terms.ts'
import type { Intent } from './topics.ts'

export type Card = { title: string; price?: string; badge?: string; button?: string; href?: string; image?: string }

export type ChatMessage = {
    role: 'shopper' | 'agent' | 'system'
    text: string
    cards: Card[]
    links: string[]
    photos?: number
}

export interface Widget {
    messages(): Promise<ChatMessage[]>
    prepare?(): Promise<void>
    send(text: string): Promise<void>
    attach(file: string): Promise<boolean>
    busy(): Promise<boolean>
    view: Locator
    brand: Locator[]
    frame: Frame | Page
}

export type DocumentedCapability = { claim: string; url: string }

export interface VendorAdapter {
    id: string
    vendor: Vendor
    detects(html: string): boolean
    open(page: Page, site: Site, intent?: Intent): Promise<Widget>
    names: string[]
    quietMs?: number
    isTransfer?(message: ChatMessage): boolean
    documented: DocumentedCapability[]
}
