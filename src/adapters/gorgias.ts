import { closePopups, frameOf, makeAdapter } from './make.ts'

const INPUT = '[data-testid="message-input"]'

export const gorgias = makeAdapter({
    id: 'gorgias',
    vendor: 'Gorgias',
    names: ['Gorgias'],
    detects: /gorgias\.chat|config\.gorgias|gorgias-chat/,
    async open(page) {
        await page.waitForLoadState('load', { timeout: 60_000 }).catch(() => {})
        const launcher = page.frameLocator('#chat-button').locator('#gorgias-chat-messenger-button')
        for (let i = 0; i < 12 && !(await launcher.isVisible().catch(() => false)); i++) {
            await page.mouse.wheel(0, i % 2 ? -300 : 600)
            await page.mouse.move(300 + i * 40, 400)
            await closePopups(page)
            await Bun.sleep(5_000)
        }
        if (await launcher.isVisible().catch(() => false)) await launcher.click()
        else await page.evaluate(() => (window as unknown as { GorgiasChat?: { init(): Promise<void>; open(): void } }).GorgiasChat?.init().then(() => (window as unknown as { GorgiasChat: { open(): void } }).GorgiasChat.open()))
        const frame = await frameOf(page, '#chat-window')
        await frame.waitForSelector(INPUT, { timeout: 45_000 })
        return {
            frame,
            input: frame.locator(INPUT),
            view: page.locator('#chat-window'),
            // The store's logo sits at the top of the conversation, not in a header.
            brand: [frame.locator('img[alt*="logo" i], [class*="logo" i], header img, header h1, header h2, [data-testid*="header" i]')]
        }
    },
    // Product cards arrive first and the written answer several seconds later.
    quietMs: 8_000,
    messages: { item: '[role="log"] article', shopperText: '^You,|You said:' },
    busy: '[role="log"] [class*="typing" i], [data-testid*="typing" i]',
    fileInput: '[data-testid="upload-image-input"]'
})
