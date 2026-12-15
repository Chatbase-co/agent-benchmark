import { z } from 'zod'
import { SiteKind, Vendor } from './terms.ts'

export const Candidate = z.object({
    vendor: Vendor,
    widget: z.string(),
    kind: SiteKind,
    url: z.string().url(),
    platform: z.enum(['shopify', 'other']).optional(),
    timezone: z.string(),
    source: z.enum(['Gorgias public list', 'found by us', 'Chatbase customer']),
    names: z.array(z.string()).optional(),
    assistantNames: z.array(z.string()).optional()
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
    billing: z.enum(['recurring', 'one-off']).optional(),
    checkedOn: z.string(),
    note: z.string().optional()
})
export type ProductType = z.infer<typeof ProductType>

export const ProductTypesFile = z.record(z.string(), ProductType)

export type Site = Candidate & { key: string; productType: ProductType }

const root = new URL('../../stores/', import.meta.url)

export const VendorExclusion = z.object({
    status: z.enum(['not tested', 'carried over']),
    carriedFrom: z.record(z.string(), z.unknown()).optional(),
    siteNote: z.string().optional(),
    reason: z.string(),
    evidence: z.record(z.string(), z.unknown()),
    checkedOn: z.string(),
    decidedBy: z.string()
})
export async function loadVendorExclusions() {
    return z.record(z.string(), VendorExclusion).parse(await Bun.file(new URL('vendor-exclusions.json', root)).json())
}

export async function loadSites(opts: { includeExcluded?: boolean } = {}): Promise<{ sites: Site[]; missingType: string[] }> {
    const candidates = CandidatesFile.parse(await Bun.file(new URL('candidates.json', root)).json())
    const types = ProductTypesFile.parse(await Bun.file(new URL('product-types.json', root)).json())
    const excluded = await loadVendorExclusions()
    const sites: Site[] = []
    const missingType: string[] = []
    for (const [key, c] of Object.entries(candidates)) {
        if (excluded[c.vendor] && !opts.includeExcluded) continue
        const productType = types[key]
        if (!productType) missingType.push(key)
        else sites.push({ key, ...c, productType })
    }
    return { sites, missingType }
}
