import { frameOf, makeAdapter, nudge } from './make.ts'

const INPUT = 'form textarea'

export const botsonic = makeAdapter({
    id: 'botsonic',
    vendor: 'Botsonic',
    names: ['Botsonic', 'Writesonic'],
    detects: /widget\.botsonic\.com|botsonic|writesonic/i,
    async open(page) {
        await nudge(page)
        const frame = await frameOf(page, 'iframe#widget-Botsonic', 60_000)
        await frame
            .waitForFunction(() => performance.getEntriesByType('resource').some((e) => /trained-status/.test(e.name)), null, { timeout: 45_000 })
            .catch(() => {})
        await Bun.sleep(1_500)
        if (!(await frame.$('#chat-panel'))) await frame.click('.widget-button', { timeout: 15_000 })
        await frame.waitForSelector('#chat-panel', { state: 'visible', timeout: 30_000 })
        await Bun.sleep(1_500)
        if (await frame.locator('#chat-panel input[type="email"], #chat-panel input[type="text"]').first().isVisible().catch(() => false))
            throw new Error('chat asks for contact details before chatting')
        await frame.waitForSelector(INPUT, { timeout: 30_000 })
        return { frame, input: frame.locator(INPUT), view: page.locator('iframe#widget-Botsonic'), brand: [frame.locator('.top-bar-container, a[href*="botsonic"], a[href*="writesonic"]')] }
    },
    messages: { item: '.message-container .likes-container:not(#jumping-dots-container)', agent: '.likes-container:not(.sent)', shopper: '.sent' },
    busy: '#jumping-dots',
    // Replies stream in with pauses; typing too early is ignored while it writes.
    quietMs: 5_000
})
