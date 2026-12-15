import { closePopups, frameOf, makeAdapter, nudge } from './make.ts'
import { pickTopic } from './topics.ts'

const COMPOSER = 'textarea[name="message"], [contenteditable="true"][role="textbox"], textarea'
const TOPIC = '[data-testid="conversation-suggestions-grid"] button'
const SUPPORT_CHIP = /^(ask support|ask a question|ask us a question|talk to support|something else)$/i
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
        await closePopups(page)
        let input = frame.locator(COMPOSER).last()
        if (!(await input.isVisible().catch(() => false))) {
            const start = frame.getByRole('button', { name: NEW_CONVERSATION }).first()
            if (await start.isVisible().catch(() => false)) await start.click()
            else await page.evaluate(() => (window as unknown as { Intercom: (c: string) => void }).Intercom('showNewMessage'))
            input = frame.locator(COMPOSER).last()
            await frame.waitForSelector(`${TOPIC}, ${COMPOSER}`, { state: 'visible', timeout: 20_000 }).catch(() => {})
            if (!(await input.isVisible().catch(() => false)) && (await frame.locator(TOPIC).first().isVisible().catch(() => false))) {
                const labels = (await frame.locator(TOPIC).allInnerTexts()).map((l) => l.replace(/\p{Extended_Pictographic}|\u200d|\ufe0f/gu, '').trim())
                const general = Math.max(0, labels.findIndex((l) => /product|general|question|other|something else|ask support/i.test(l)))
                const free = labels.findIndex((l) => /^ask support$/i.test(l))
                await frame.locator(TOPIC).nth(free >= 0 ? free : intent ? await pickTopic(labels, intent) : general).click({ timeout: 6_000 })
            }
            if (!(await input.isVisible().catch(() => false))) {
                const chip = frame.getByRole('button', { name: SUPPORT_CHIP }).first()
                if (await chip.isVisible().catch(() => false)) await chip.click({ timeout: 6_000 }).catch(() => {})
            }
            await input.waitFor({ state: 'visible', timeout: 30_000 })
        }
        if (await frame.locator('input[type="email"]').first().isVisible().catch(() => false)) throw new Error('chat asks for contact details before chatting')
        return { frame, input, view: page.locator('iframe[name="intercom-messenger-frame"]'), brand: [
                frame.locator('header, nav, [class*="header" i] img, [data-testid*="header" i]'),
                frame.getByText(/^\s*Fin\b|•\s*AI Agent\b/)
            ]
        }
    },
    messages: { item: '[data-testid="conversation-part"], .intercom-conversation-part, [class*="conversation-part" i]' },
    busy: '[class*="typing" i], [data-testid*="typing" i], [aria-label*="typing" i]',
    busyText: /^typing(\.{0,3}|…)$/i,
    sendButton: 'button[aria-label*="send" i], button[data-testid*="send" i], button[type="submit"]'
})
