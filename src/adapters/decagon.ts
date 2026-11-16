import { frameOf, makeAdapter, nudge } from './make.ts'

const INPUT = '#duet-widget textarea:not(.g-recaptcha-response)'

export const decagon = makeAdapter({
    id: 'decagon',
    vendor: 'Decagon',
    names: ['Decagon', 'Duet'],
    detects: /decagon\.ai|decagon-ai-chat|enable_decagon_chat/,
    async open(page) {
        await nudge(page)
        await page.waitForFunction(() => (window as unknown as { duet?: { isReady?(): boolean } }).duet?.isReady?.(), null, { timeout: 180_000, polling: 1_000 })
        await Bun.sleep(2_000)
        const frame = await frameOf(page, '#decagon-iframe')
        const storeButton = page.locator('#decagon-ai-chat-button')
        const launcher = frame.getByRole('button', { name: 'Open Chat Agent' })
        const click = async (l: typeof launcher) => (await l.isVisible().catch(() => false)) && (await l.click({ timeout: 10_000 }).then(() => true, () => false))
        if (!(await click(storeButton)) && !(await click(launcher))) await page.evaluate(() => (window as unknown as { duet: { open(): void } }).duet.open())
        await frame.waitForFunction((sel) => document.querySelector(sel) || /CAPTCHA verification failed/i.test(document.body.innerText), INPUT, { timeout: 45_000 })
        if (!(await frame.$(INPUT))) throw new Error('chat asks for a CAPTCHA')
        return { frame, input: frame.locator(INPUT), view: page.locator('#decagon-iframe'), brand: [frame.locator('#duet-widget header, [alt="Assistant avatar"]')] }
    },
    messages: { item: '#chatbot-container [role="listitem"], #chatbot-container .widget-chat-bubble', ignore: '.sr-only' },
    busy: '#chatbot-container [class*="typing"], #chatbot-container [class*="loading"]'
})
