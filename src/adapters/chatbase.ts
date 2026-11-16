import { sentOrThrow } from './make.ts'
import { readMessages } from './read-messages.ts'
import type { VendorAdapter, Widget } from './types.ts'

const INPUT = '[data-testid="chat-input"]'
const SELECTORS = {
    item: 'section[data-messages-container] > div',
    agent: '[data-slot="assistant-message"]',
    // The widget repeats each message for screen readers ("The assistant said: …").
    ignore: '.sr-only'
}

export const chatbase: VendorAdapter = {
    id: 'chatbase',
    vendor: 'Chatbase',
    names: ['Chatbase'],
    documented: [],
    detects: (html) => /chatbase\.co\/embed\.min\.js|chatbase-bubble|window\.chatbase/.test(html),

    async open(page) {
        // The bubble loads after the visitor interacts, as on a real visit.
        await page.mouse.wheel(0, 600)
        await page.mouse.move(400, 400)
        const bubble = page.locator('#chatbase-bubble-button')
        await bubble.waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {})
        if (await bubble.isVisible()) await bubble.click()
        else await page.evaluate(() => (window as unknown as { chatbase?: (cmd: string) => void }).chatbase?.('open'))

        const handle = await page.waitForSelector('#chatbase-bubble-window iframe', { timeout: 30_000 })
        const frame = await handle.contentFrame()
        if (!frame) throw new Error('chat window has no frame')
        await frame.waitForSelector(INPUT, { timeout: 30_000 })

        const widget: Widget = {
            frame,
            view: page.locator('#chatbase-bubble-window'),
            brand: [
                frame.locator('main[role="dialog"] h1'),
                frame.locator('[data-slot="avatar"]'),
                // "Powered by Chatbase" footer (shown on some plans)
                frame.locator('div:has(> p:has-text("Powered by"))')
            ],
            messages: () => readMessages(frame, SELECTORS),
            async send(text) {
                const input = frame.locator(INPUT)
                await input.fill(text)
                await input.press('Enter')
                await sentOrThrow(input, () => frame.locator('button[type="submit"], button[aria-label*="send" i]').last().click({ timeout: 5_000 }).catch(() => {}))
            },
            async attach(file) {
                const input = frame.locator('input[type="file"]').first()
                if ((await input.count()) === 0) return false
                await input.setInputFiles(file)
                return true
            },
            busy: () =>
                frame.evaluate(
                    (sel) =>
                        !!document.querySelector('[data-loading-assistant="true"]') ||
                        !!(document.querySelector(sel) as HTMLTextAreaElement | null)?.disabled,
                    INPUT
                )
        }
        return widget
    }
}
