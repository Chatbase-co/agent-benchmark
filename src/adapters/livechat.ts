import { frameOf, makeAdapter, nudge } from './make.ts'

const INPUT = 'textarea:not([aria-hidden="true"])'

export const livechat = makeAdapter({
    id: 'livechat',
    vendor: 'LiveChat',
    names: ['LiveChat', 'ChatBot.com'],
    detects: /cdn\.livechatinc\.com|__lc\.license|LiveChatWidget/,
    async open(page) {
        await nudge(page)
        await page.waitForFunction(() => !!(window as unknown as { LiveChatWidget?: unknown }).LiveChatWidget, null, { timeout: 60_000 })
        await page.evaluate(() => (window as unknown as { LiveChatWidget: { call(c: string): void } }).LiveChatWidget.call('maximize'))
        const frame = await frameOf(page, '#chat-widget-container iframe#chat-widget', 45_000)
        await frame.waitForSelector(`${INPUT}, form input, button`, { timeout: 45_000 })
        await Bun.sleep(3_000)
        if (await frame.locator('form input:not([type="hidden"]), form textarea').first().isVisible().catch(() => false)) throw new Error('chat asks for contact details before chatting')
        const start = frame.getByRole('button', { name: /^let'?s chat$/i }).first()
        if (await start.isVisible().catch(() => false)) await start.click()
        await frame.waitForSelector(INPUT, { state: 'visible', timeout: 30_000 })
        return { frame, input: frame.locator(INPUT).first(), view: page.locator('#chat-widget-container'), brand: [frame.locator('[class*="header" i] img, [class*="header" i] h2, a[href*="livechat.com"]')] }
    },
    messages: { item: '#message-list [role="grid"] > div', ignore: '[role="status"], time' },
    busy: '#message-list [class*="typing" i]',
    fileInput: '#fileupload'
})
