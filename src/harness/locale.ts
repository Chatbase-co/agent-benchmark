import type { Page } from 'playwright'
import type { Site } from '../domain/sites.ts'

type Localization = { country: string | null; currency: string | null }

const current = (page: Page): Promise<Localization> =>
    page
        .evaluate(() => {
            const s = (window as unknown as { Shopify?: { country?: string; currency?: { active?: string } } }).Shopify
            return { country: s?.country ?? null, currency: s?.currency?.active ?? null }
        })
        .catch(() => ({ country: null, currency: null }))

async function settled(page: Page): Promise<Localization> {
    let now = await current(page)
    for (let i = 0; i < 10 && now.country === null; i++) {
        await page.waitForTimeout(1_000)
        now = await current(page)
    }
    return now
}

export async function chooseUnitedStates(page: Page, site: Site): Promise<Localization> {
    let now = await settled(page)
    if (site.platform !== 'shopify') return now
    for (let attempt = 0; attempt < 3 && now.country !== null && now.country !== 'US'; attempt++) {
        await page
            .evaluate(async () => {
                const body = new URLSearchParams({ form_type: 'localization', utf8: '✓', _method: 'put', country_code: 'US', return_to: location.pathname })
                await fetch('/localization', { method: 'POST', body, credentials: 'same-origin', redirect: 'follow' })
            })
            .catch(() => {})
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => {})
        await page.waitForTimeout(2_000)
        now = await settled(page)
    }
    return now
}
