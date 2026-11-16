// Ada's older embed (one store in the pool) and its newer messaging app.
import { makeAdapter, nudge } from './make.ts'

export const ada = makeAdapter({
    id: 'ada',
    vendor: 'Ada',
    names: ['Ada'],
    detects: /static\.ada\.support|adaSettings|ada-embed/,
    async open(page) {
        await nudge(page)
        await page.waitForSelector('#ada-button-frame', { timeout: 30_000 }).catch(() => {})
        await page.keyboard.press('Escape').catch(() => {})
        const button = page.frameLocator('#ada-button-frame').locator('#ada-chat-button')
        if (await button.isVisible().catch(() => false)) await button.click({ timeout: 10_000 }).catch(() => {})
        if (!(await page.locator('#ada-chat-frame').isVisible().catch(() => false)))
            await page.evaluate(() => (window as unknown as { adaEmbed?: { toggle(): void } }).adaEmbed?.toggle())
        const handle = await page.waitForSelector('#ada-chat-frame', { state: 'visible', timeout: 30_000 })
        const frame = (await handle.contentFrame())!
        await frame.waitForSelector('[data-testid="MessageInput"]', { timeout: 30_000 })
        await Bun.sleep(4_000)
        return { frame, input: frame.locator('[data-testid="MessageInput"]'), view: page.locator('#ada-chat-frame'), brand: [frame.locator('header img, header h1, header h2')] }
    },
    messages: { item: '[data-testid="MessageList"] > * > *, [data-testid="MessageList"] > *' },
    busy: '[data-testid*="yping" i], [class*="typing" i]',
    sendButton: '[data-testid="SendButton"]'
})

const APP_FRAME = /static\.ada\.support\/messaging\/.*\/app\/index\.html/
const INPUT = 'textarea[placeholder^="Message"]'

export const adaMessaging = makeAdapter({
    id: 'ada-messaging',
    vendor: 'Ada',
    names: ['Ada'],
    detects: /static\.ada\.support|adaEmbed/,
    async open(page) {
        await nudge(page)
        await page.waitForFunction(() => !!(window as unknown as { adaEmbed?: unknown }).adaEmbed, null, { timeout: 60_000 })
        await Bun.sleep(3_000)
        await page.keyboard.press('Escape').catch(() => {})
        const appFrame = () => page.frames().find((f) => APP_FRAME.test(f.url()))
        const visible = async () => !!(await appFrame()?.locator(INPUT).isVisible().catch(() => false))
        if (!(await visible())) await page.evaluate(() => (window as unknown as { adaEmbed: { toggle(): void } }).adaEmbed.toggle())
        for (let t = 0; t < 45 && !(await visible()); t++) await Bun.sleep(1_000)
        const frame = appFrame()
        if (!frame) throw new Error('Ada messaging app did not open')
        await Bun.sleep(4_000)
        const frameEl = page.locator('iframe[src*="static.ada.support/messaging"]').last()
        return { frame, input: frame.locator(INPUT), view: frameEl, brand: [frame.locator('#ada-chat-header-title, header img, header [class*="avatar" i]')] }
    },
    messages: { item: '[role="log"] [data-message-id]', ignore: '.sr-only, [data-testid*="timestamp" i]' },
    busy: '[data-testid*="yping" i], [class*="typing" i]',
    sendButton: 'button[aria-label*="Send" i]'
})
