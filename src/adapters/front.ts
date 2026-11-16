import { closePopups, frameOf, makeAdapter } from './make.ts'
import { pickTopic } from './topics.ts'

// Front re-renders after its "Did that help?" prompt; only the visible box counts.
const INPUT = 'textarea:visible'
const OPTION = 'button[class*="MultiChoice"]'
const PICK = /produ[ck]t|shop|recommend|sales|buy|question|ask|other|something else|general/i

export const front = makeAdapter({
    id: 'front',
    vendor: 'Front',
    names: ['Front Chat', 'Frontapp', 'FrontChat'],
    detects: /chat-assets\.frontapp\.com|FrontChat|frontChatId/,
    async open(page, intent) {
        await page.waitForLoadState('load', { timeout: 60_000 }).catch(() => {})
        const ready = () => page.evaluate(() => ((document.querySelector('#front-chat-iframe') as HTMLElement | null)?.offsetWidth ?? 0) > 0).catch(() => false)
        for (let i = 0; i < 18 && !(await ready()); i++) {
            await page.mouse.wheel(0, i % 2 ? -300 : 600)
            await page.mouse.move(300 + i * 40, 400)
            await closePopups(page)
            await Bun.sleep(5_000)
        }
        await page.evaluate(() => (window as unknown as { FrontChat?: (c: string) => void }).FrontChat?.('show'))
        const frame = await frameOf(page, '#front-chat-iframe')
        const input = frame.locator(INPUT).first()
        // Some Front chats start with a menu of buttons; pick the general one, like a visitor would.
        for (let step = 0; step < 4 && !(await input.isVisible().catch(() => false)); step++) {
            await frame.waitForSelector(`${INPUT}, ${OPTION}, input[type="email"]`, { state: 'visible', timeout: 20_000 }).catch(() => {})
            const labels = (await frame.locator(OPTION).allInnerTexts()).map((l) => l.trim())
            if (!labels.length) break
            // The topic a visitor with this question would pick; the general one if unsure.
            const general = labels.findIndex((l) => PICK.test(l))
            const chosen = intent ? await pickTopic(labels, intent) : Math.max(0, general)
            await frame.locator(OPTION).nth(chosen).click({ timeout: 6_000 })
            await Bun.sleep(3_000)
        }
        if (await frame.locator('input[type="email"]').first().isVisible().catch(() => false)) throw new Error('chat asks for contact details before chatting')
        await input.waitFor({ state: 'visible', timeout: 20_000 })
        return { frame, input, view: page.locator('#front-chat-iframe'), brand: [frame.locator('header img, header h1, header h2, a[href*="front.com"]')] }
    },
    // After each answer Front asks "Did that answer your question?" and disables the text
    // box. A visitor who wants to go on picks "Yes, that helped". Sometimes
    // that ends Front's conversation; the visitor then starts a new one and picks the
    // general topic, losing Front's earlier context (Front's own design).
    async beforeSend(o) {
        const go = /^(yes, that helped|yes|start (a )?new conversation|ask (another|a new) question|i have a (different|new) question|something else|other)[.!]?$/i
        // "Conversation has ended" and its "Start new conversation" button can take ~30 s to show.
        for (let i = 0; i < 16 && !(await o.input.isEditable({ timeout: 1_000 }).catch(() => false)); i++) {
            const button = o.frame.getByRole('button', { name: go }).first()
            if (await button.isVisible().catch(() => false)) await button.click({ timeout: 6_000 }).catch(() => {})
            await Bun.sleep(2_500)
        }
    },
    messages: {
        // One element per bubble: after a restart Front can put the visitor's message
        // and the AI answer in one list item.
        item: '[data-testid="message-inbound-div"], [data-testid="message-outbound-div"]',
        agent: '[data-testid="message-inbound-div"]',
        shopper: '[data-testid="message-outbound-div"]'
    },
    busy: '[class*="typing" i]',
    fileInput: 'input[data-testid="attachments-button-id"]'
})
