// Sites (stores and non-store sites) and their product types.
import { z } from 'zod'
import { SiteKind, Vendor } from './terms.ts'

export const Candidate = z.object({
    vendor: Vendor,
    /** Which adapter reads this site's chat. A vendor can have several (Ada has two). */
    widget: z.string(),
    kind: SiteKind,
    url: z.string().url(),
    /** How the cart is read: from the store's own cart data, or from the screenshot. */
    platform: z.enum(['shopify', 'other']).optional(),
    timezone: z.string(),
    source: z.enum(['Gorgias public list', 'found by us', 'Chatbase customer'])
})
export type Candidate = z.infer<typeof Candidate>

export const CandidatesFile = z.record(z.string(), Candidate)
export type CandidatesFile = z.infer<typeof CandidatesFile>

export const ProductType = z.object({
    url: z.string(),
    type: z.string(),
    withArticle: z.string(),
    source: z.string(),
    evidence: z.string(),
    status: z.enum(['ok', 'not-eligible']),
    checkedOn: z.string(),
    note: z.string().optional()
})
export type ProductType = z.infer<typeof ProductType>

export const ProductTypesFile = z.record(z.string(), ProductType)

/** A site ready to draw: a candidate with its product type. */
export type Site = Candidate & { key: string; productType: ProductType }

const root = new URL('../../stores/', import.meta.url)

/** Vendors that aren't run, with the reason shown on the site (Tidio excluded; Gorgias carried over). */
export const VendorExclusion = z.object({
    /**
     * not tested: excluded and disclosed (Tidio).
     * carried over: can't be run now, so the site keeps its last published results, labelled (Gorgias).
     */
    status: z.enum(['not tested', 'carried over']),
    carriedFrom: z.record(z.string(), z.unknown()).optional(),
    /** The one line shown with a carried-over vendor's results on the site. */
    siteNote: z.string().optional(),
    reason: z.string(),
    evidence: z.record(z.string(), z.unknown()),
    checkedOn: z.string(),
    decidedBy: z.string()
})
export async function loadVendorExclusions() {
    return z.record(z.string(), VendorExclusion).parse(await Bun.file(new URL('vendor-exclusions.json', root)).json())
}

export async function loadSites(): Promise<{ sites: Site[]; missingType: string[] }> {
    const candidates = CandidatesFile.parse(await Bun.file(new URL('candidates.json', root)).json())
    const types = ProductTypesFile.parse(await Bun.file(new URL('product-types.json', root)).json())
    const excluded = await loadVendorExclusions()
    const sites: Site[] = []
    const missingType: string[] = []
    for (const [key, c] of Object.entries(candidates)) {
        if (excluded[c.vendor]) continue
        const productType = types[key]
        if (!productType) missingType.push(key)
        else sites.push({ key, ...c, productType })
    }
    return { sites, missingType }
}
