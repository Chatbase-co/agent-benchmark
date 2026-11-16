// Freshdesk's chat is Freshchat (Freddy AI).
import { closePopups, frameOf, makeAdapter } from './make.ts'
import { pickTopic } from './topics.ts'

const INPUT = '#app-conversation-editor'

export const freshdesk = makeAdapter({
    id: 'freshdesk',
    vendor: 'Freshdesk',
    names: ['Freshdesk', 'Freshchat', 'Freshworks', 'Freddy'],
    detects: /wchat\.freshchat\.com|fw-cdn\.com|fcWidget|freshchat/i,
    async open(page, intent) {
        await page.waitForLoadState('load', { timeout: 60_000 }).catch(() => {})
        const loaded = () => page.evaluate(() => !!(window as unknown as { fcWidget?: { isLoaded?(): boolean } }).fcWidget?.isLoaded?.()).catch(() => false)
        for (let i = 0; i < 12 && !(await loaded()); i++) {
            await page.mouse.wheel(0, i % 2 ? -300 : 600)
            await page.mouse.move(300 + i * 40, 400)
            await closePopups(page)
            await Bun.sleep(5_000)
        }
        if (!(await loaded())) throw new Error('chat did not load')
        await page.evaluate(() => {
            const w = (window as unknown as { fcWidget: { show(): void; open(): void } }).fcWidget
            w.show()
            w.open()
        })
        const frame = await frameOf(page, '#fc_frame iframe#fc_widget')
        await frame.waitForSelector(`${INPUT}, .channel-list a.channel-link, input[type="email"]`, { state: 'visible', timeout: 30_000 }).catch(() => {})
        const channels = frame.locator('.channel-list a.channel-link')
        if (!(await frame.locator(INPUT).isVisible().catch(() => false)) && (await channels.count()) > 0) {
            // Pick the topic a visitor with this question would click.
            const names = (await channels.allInnerTexts()).map((t) => t.trim())
            await channels.nth(await pickTopic(names, intent)).click()
        }
        if (await frame.locator('input[type="email"]').first().isVisible().catch(() => false)) throw new Error('chat asks for contact details before chatting')
        await frame.locator(INPUT).waitFor({ state: 'visible', timeout: 20_000 })
        return { frame, input: frame.locator(INPUT), view: page.locator('#fc_frame'), brand: [frame.locator('.h-header, .channel-header, .header-content, [class*="agent-info" i], [class*="agent-name" i], [class*="agent-detail" i], [class*="agent" i] img')] }
    },
    messages: { item: 'li.fc-ui-message', agent: '.agent-msg', shopper: 'li.fc-ui-message:not(.agent-msg)', ignore: '.fc-message-time, .message-time' },
    busy: '.typing-indicator',
    fileInput: '#fileUploadInput'
})
