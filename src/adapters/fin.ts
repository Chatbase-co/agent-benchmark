// Fin, on Intercom's Messenger. Intercom's loader won't start in a browser that
// calls itself "HeadlessChrome", so runs use a visible browser window.
import { closePopups, frameOf, makeAdapter, nudge } from './make.ts'
import { pickTopic } from './topics.ts'

const COMPOSER = 'textarea[name="message"], [contenteditable="true"][role="textbox"], textarea'
const TOPIC = '[data-testid="conversation-suggestions-grid"] button'
const NEW_CONVERSATION = /^(send us a message|ask a question|chat with us|start a conversation|new conversation|send a message|message us)/i

export const fin = makeAdapter({
    id: 'intercom',
    vendor: 'Fin',
    names: ['Intercom', 'Fin AI Agent', 'Fin AI', 'Fin'],
    detects: /widget\.intercom\.io|intercomSettings|Intercom\(/,
    async open(page, intent) {
        await closePopups(page)
        await nudge(page)
        await page.waitForFunction(() => (window as unknown as { Intercom?: { booted?: boolean } }).Intercom?.booted, null, { timeout: 60_000 })
        await page.evaluate(() => (window as unknown as { Intercom: (c: string) => void }).Intercom('show'))
        const frame = await frameOf(page, 'iframe[name="intercom-messenger-frame"]')
        await Bun.sleep(3_000)
        let input = frame.locator(COMPOSER).last()
        if (!(await input.isVisible().catch(() => false))) {
            const start = frame.getByRole('button', { name: NEW_CONVERSATION }).first()
            if (await start.isVisible().catch(() => false)) await start.click()
            else await page.evaluate(() => (window as unknown as { Intercom: (c: string) => void }).Intercom('showNewMessage'))
            input = frame.locator(COMPOSER).last()
            // Some Fin chats start with a menu of topics and show the text box only after
            // one is picked: pick the one a visitor with this question would pick.
            await frame.waitForSelector(`${TOPIC}, ${COMPOSER}`, { state: 'visible', timeout: 20_000 }).catch(() => {})
            if (!(await input.isVisible().catch(() => false)) && (await frame.locator(TOPIC).first().isVisible().catch(() => false))) {
                const labels = (await frame.locator(TOPIC).allInnerTexts()).map((l) => l.replace(/\p{Extended_Pictographic}|\u200d|\ufe0f/gu, '').trim())
                const general = Math.max(0, labels.findIndex((l) => /product|general|question|other|something else/i.test(l)))
                await frame.locator(TOPIC).nth(intent ? await pickTopic(labels, intent) : general).click({ timeout: 6_000 })
            }
            await input.waitFor({ state: 'visible', timeout: 30_000 })
        }
        if (await frame.locator('input[type="email"]').first().isVisible().catch(() => false)) throw new Error('chat asks for contact details before chatting')
        return { frame, input, view: page.locator('iframe[name="intercom-messenger-frame"]'), brand: [
                frame.locator('header, nav, [class*="header" i] img, [data-testid*="header" i]'),
                // Sender lines under messages ("Fin • AI Agent • Just now") name the vendor.
                frame.getByText(/^\s*Fin\b|•\s*AI Agent\b/)
            ]
        }
    },
    messages: { item: '[data-testid="conversation-part"], .intercom-conversation-part, [class*="conversation-part" i]' },
    busy: '[class*="typing" i], [data-testid*="typing" i], [aria-label*="typing" i]',
    sendButton: 'button[aria-label*="send" i], button[data-testid*="send" i], button[type="submit"]'
})
