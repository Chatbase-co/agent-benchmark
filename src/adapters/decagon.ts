import { closePopups, frameOf, makeAdapter, nudge } from './make.ts'

const FRAME = '#decagon-iframe, iframe[src*="decagon.ai"]'
const INPUT = '#duet-widget textarea:not(.g-recaptcha-response)'

export const decagon = makeAdapter({
    id: 'decagon',
    vendor: 'Decagon',
    names: ['Decagon', 'Duet'],
    detects: /decagon\.ai|decagon-ai-chat|enable_decagon_chat/,
    async open(page) {
        await nudge(page)
        await Bun.sleep(2_000)
        await closePopups(page)
        await page.waitForFunction(() => (window as unknown as { duet?: { isReady?(): boolean } }).duet?.isReady?.(), null, { timeout: 180_000, polling: 1_000 })
        await Bun.sleep(2_000)
        const frame = await frameOf(page, FRAME)
        const storeButton = page.locator('#decagon-ai-chat-button')
        const launcher = frame.getByRole('button', { name: 'Open Chat Agent' })
        const click = async (l: typeof launcher) => (await l.isVisible().catch(() => false)) && (await l.click({ timeout: 10_000 }).then(() => true, () => false))
        if (!(await click(storeButton)) && !(await click(launcher))) await page.evaluate(() => (window as unknown as { duet: { open(): void } }).duet.open())
        let chat = await frameOf(page, FRAME)
        if (!(await chat.waitForSelector(INPUT, { timeout: 8_000 }).then(() => true, () => false))) {
            await page.evaluate(() => (window as unknown as { duet: { open(): void } }).duet.open())
            chat = await frameOf(page, FRAME)
        }
        await chat.waitForFunction((sel) => document.querySelector(sel) || /CAPTCHA verification failed/i.test(document.body.innerText), INPUT, { timeout: 45_000 })
        if (!(await chat.$(INPUT))) throw new Error('chat asks for a CAPTCHA')
        return { frame: chat, input: chat.locator(INPUT), view: page.locator(FRAME).first(), brand: [chat.locator('#duet-widget header, [alt="Assistant avatar"]')] }
    },
    messages: { item: '#chatbot-container [role="listitem"], #chatbot-container .widget-chat-bubble', ignore: '.sr-only' },
    busy: '#chatbot-container [class*="typing"], #chatbot-container [class*="loading"]'
})
