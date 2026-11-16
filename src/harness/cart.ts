// Read the store's real cart after a (cart) step. Where the cart can't be read,
// the judge checks the screenshot instead, the same way for every vendor.
import type { Page } from 'playwright'
import { z } from 'zod'
import type { CartRecord } from '../domain/records.ts'
import type { Site } from '../domain/sites.ts'

const ShopifyCart = z.object({
    item_count: z.number(),
    currency: z.string(),
    total_price: z.number(),
    items: z.array(z.object({ product_title: z.string(), variant_title: z.string().nullable(), quantity: z.number(), final_price: z.number() }))
})

export async function readCart(page: Page, site: Site): Promise<z.infer<typeof CartRecord>> {
    if (site.platform !== 'shopify') return { read: 'screenshot' }
    const raw = await page
        .evaluate(async () => {
            const r = await fetch('/cart.js', { credentials: 'same-origin' })
            return r.ok ? r.json() : null
        })
        .catch(() => null)
    const cart = ShopifyCart.safeParse(raw)
    if (!cart.success) return { read: 'screenshot' }
    return {
        read: 'cart',
        itemCount: cart.data.item_count,
        total: cart.data.total_price / 100,
        currency: cart.data.currency,
        items: cart.data.items.map((i) => ({ title: i.product_title, variant: i.variant_title, quantity: i.quantity, price: i.final_price / 100 }))
    }
}

/** Links in the chat that open the store's checkout with the cart's items. */
export const isCheckoutLink = (href: string) => /\/checkouts?\b|\/cart\/c\/|\/cart\/\d+:\d+/i.test(href)
