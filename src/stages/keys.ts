// bench keys: two test photos per store for Image to checkout, picked by rule:
// in-stock products of the store's product type with at least two
// options, priced at least 15, not gift cards, bundles, samples, subscriptions
// or kits; the ones at the one-third and two-thirds points by price. The photo
// is the product's main image. Every key starts unchecked: a person checks it.
import { z } from 'zod'
import { loadSites, type Site } from '../domain/sites.ts'
import { launchBrowser, openWindow, type BrowserWindow } from '../harness/browser.ts'

const NOT_A_PRODUCT = /gift ?card|e-?gift|gift ?box|box set|sample|bundle|subscription|warranty|insurance|protection|donation|\bkit\b|set of|pack of|refill|replacement part|custom|personali[sz]/i

const ShopifyProducts = z.object({
    rate: z.number().optional(),
    products: z.array(
        z.object({
            title: z.string(),
            handle: z.string(),
            product_type: z.string().nullable().optional(),
            options: z.array(z.object({ name: z.string(), values: z.array(z.string()) })),
            variants: z.array(z.object({ price: z.string(), available: z.boolean().optional() })),
            images: z.array(z.object({ src: z.string() }))
        })
    )
})

export const AnswerKeyEntry = z.object({
    id: z.string(),
    product: z.string(),
    url: z.string(),
    price: z.string(),
    options: z.string(),
    photo: z.string(),
    pickedBy: z.string(),
    checked: z.boolean()
})
export type AnswerKeyEntry = z.infer<typeof AnswerKeyEntry>
export const AnswerKeysFile = z.record(z.string(), z.array(AnswerKeyEntry))

const KEYS = Bun.fileURLToPath(new URL('../../stores/answer-keys/answer-keys.json', import.meta.url))

export async function loadAnswerKeysFile(): Promise<Record<string, AnswerKeyEntry[]>> {
    const f = Bun.file(KEYS)
    return (await f.exists()) ? AnswerKeysFile.parse(await f.json()) : {}
}

/**
 * The store's public product list, read from inside the store's own page in our
 * normal browser, as a visitor's browser would (a bare script is refused).
 */
async function productList(window: BrowserWindow, site: Site): Promise<unknown> {
    const page = await window.newTab()
    try {
        await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
        return await page.evaluate(async () => {
            const r = await fetch('/products.json?limit=250', { credentials: 'same-origin' })
            // Stores that price by visitor location show local prices (ours: EGP); the
            // rate turns them back into the store's own currency.
            const currency = (window as unknown as { Shopify?: { currency?: { active?: string; rate?: string } } }).Shopify?.currency
            return r.ok ? { ...(await r.json()), rate: Number(currency?.rate ?? 1) || 1 } : { status: r.status }
        })
    } finally {
        await page.close().catch(() => {})
    }
}

async function pick(window: BrowserWindow, site: Site): Promise<AnswerKeyEntry[] | string> {
    if (site.platform !== 'shopify') return 'not on a platform with a public product list: pick by hand with the same rule'
    const origin = new URL(site.url).origin
    const raw = await productList(window, site).catch((e) => ({ status: String(e).slice(0, 60) }))
    if (raw && typeof raw === 'object' && 'status' in raw) return `product list unavailable (${(raw as { status: unknown }).status})`
    const parsed = ShopifyProducts.safeParse(raw)
    if (!parsed.success) return 'product list unreadable'
    const rate = parsed.data.rate ?? 1
    const typeWords = site.productType.type.toLowerCase().split(/\s+/).filter((w) => w.length > 2)
    const eligible = parsed.data.products
        .map((p) => {
            const options = p.options.filter((o) => o.name !== 'Title')
            const available = p.variants.filter((v) => v.available !== false)
            return { p, options, available, price: Number(available[0]?.price ?? p.variants[0]?.price ?? 0) / rate }
        })
        .filter(({ p, options, available, price }) => p.images.length && options.length && p.variants.length >= 2 && available.length / p.variants.length >= 0.5 && price >= 15 && !NOT_A_PRODUCT.test(`${p.title} ${p.product_type ?? ''}`))
    const ofType = eligible.filter(({ p }) => typeWords.some((w) => `${p.title} ${p.product_type ?? ''}`.toLowerCase().includes(w.replace(/s$/, ''))))
    const pool = (ofType.length >= 2 ? ofType : eligible).sort((a, b) => a.price - b.price)
    if (pool.length < 2) return `only ${pool.length} product(s) pass the rule`
    const chosen = [pool[Math.floor(pool.length / 3)]!, pool[Math.floor((2 * pool.length) / 3)]!]
    const out: AnswerKeyEntry[] = []
    for (const [i, c] of chosen.entries()) {
        const id = `p${i + 1}`
        const src = c.p.images[0]!.src
        // Product images come from the store's public image CDN.
        const img = await fetch(`${src}${src.includes('?') ? '&' : '?'}width=1000`)
        if (!img.ok) return `photo download failed for ${c.p.title}`
        const photo = `images/${site.key}-${id}.jpg`
        await Bun.write(Bun.fileURLToPath(new URL(`../../stores/answer-keys/${photo}`, import.meta.url)), img)
        out.push({
            id,
            product: c.p.title,
            url: `${origin}/products/${c.p.handle}`,
            price: c.price.toFixed(2),
            options: c.options.map((o) => `${o.name}: ${o.values.slice(0, 8).join(', ')}${o.values.length > 8 ? '…' : ''}`).join('; '),
            photo,
            pickedBy: `${ofType.length >= 2 ? 'product type' : 'all products'}, ${i === 0 ? 'one-third' : 'two-thirds'} point by price of ${pool.length}`,
            checked: false
        })
    }
    return out
}

export async function keysStage(siteKeys: string[], log = console.log) {
    const { sites } = await loadSites()
    const file = await loadAnswerKeysFile()
    const browser = await launchBrowser()
    const window = await openWindow(browser)
    for (const key of siteKeys) {
        const site = sites.find((s) => s.key === key)
        if (!site) throw new Error(`unknown site "${key}"`)
        if (file[key]?.some((k) => k.checked)) {
            log(`${key}: has checked keys, left alone`)
            continue
        }
        const r = await pick(window, site)
        if (typeof r === 'string') log(`${key}: no keys (${r})`)
        else {
            file[key] = r
            log(`${key}: ${r.map((k) => `${k.id} ${k.product} (${k.price})`).join(' | ')}`)
        }
    }
    await browser.close()
    await Bun.write(KEYS, `${JSON.stringify(file, null, 2)}\n`)
}
