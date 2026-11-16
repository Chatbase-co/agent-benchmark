import { closePopups, frameOf, makeAdapter } from './make.ts'

const INPUT = 'textarea#composer-input, textarea[placeholder]:not([aria-hidden])'

export const zendesk = makeAdapter({
    id: 'zendesk',
    vendor: 'Zendesk',
    names: ['Zendesk'],
    detects: /static\.zdassets\.com\/ekr\/snippet\.js|ze-snippet|zendeskWidget/,
    async open(page) {
        await closePopups(page)
        const launcher = page.frameLocator('iframe#launcher').locator('button').first()
        await launcher.waitFor({ timeout: 30_000 }).catch(() => {})
        const clicked = (await launcher.isVisible().catch(() => false)) && (await launcher.click({ timeout: 10_000 }).then(() => true, () => false))
        if (!clicked) await page.evaluate(() => (window as unknown as { zE?: (a: string, b: string) => void }).zE?.('messenger', 'open'))
        const frame = await frameOf(page, 'iframe[title="Messaging window"], iframe[name="Messaging window"]')
        await frame.waitForSelector(INPUT, { timeout: 60_000 })
        await Bun.sleep(3_000)
        await closePopups(page)
        return {
            frame,
            input: frame.locator(INPUT).first(),
            view: page.locator('iframe[title="Messaging window"], iframe[name="Messaging window"]'),
            brand: [frame.locator('[data-garden-id="avatars.avatar"], header h1, header h2, header img, [role="dialog"] > div:first-child h1, [role="dialog"] > div:first-child img')]
        }
    },
    // Every message sits in one wrapper; each bubble is a live region inside the log.
    messages: { item: '[role="log"] [aria-live="polite"]' },
    busy: '[role="log"] [data-garden-id^="loaders."]'
})
