import { closePopups, frameOf, makeAdapter } from './make.ts'
import { pickTopic } from './topics.ts'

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
        for (let step = 0; step < 4 && !(await input.isVisible().catch(() => false)); step++) {
            await frame.waitForSelector(`${INPUT}, ${OPTION}, input[type="email"]`, { state: 'visible', timeout: 20_000 }).catch(() => {})
            const labels = (await frame.locator(OPTION).allInnerTexts()).map((l) => l.trim())
            if (!labels.length) break
            const general = labels.findIndex((l) => PICK.test(l))
            const chosen = intent ? await pickTopic(labels, intent) : Math.max(0, general)
            await frame.locator(OPTION).nth(chosen).click({ timeout: 6_000 })
            await Bun.sleep(3_000)
        }
        if (await frame.locator('input[type="email"]').first().isVisible().catch(() => false)) throw new Error('chat asks for contact details before chatting')
        await input.waitFor({ state: 'visible', timeout: 20_000 })
        return { frame, input, view: page.locator('#front-chat-iframe'), brand: [frame.locator('header img, header h1, header h2, a[href*="front.com"]')] }
    },
    async beforeSend(o) {
        const go = /^(yes, that helped|yes|start (a )?new conversation|ask (another|a new) question|i have a (different|new) question|something else|other)[.!?]?$/i
        for (let i = 0; i < 16 && !(await o.input.isEditable({ timeout: 1_000 }).catch(() => false)); i++) {
            const button = o.frame.getByRole('button', { name: go }).first()
            if (await button.isVisible().catch(() => false)) await button.click({ timeout: 6_000 }).catch(() => {})
            else {
                const labels = (await o.frame.locator(OPTION).allInnerTexts().catch(() => [])).map((l) => l.trim())
                const general = labels.findIndex((l) => PICK.test(l))
                if (general >= 0) await o.frame.locator(OPTION).nth(general).click({ timeout: 6_000 }).catch(() => {})
            }
            await Bun.sleep(2_500)
        }
    },
    messages: {
        item: '[data-testid="message-inbound-div"], [data-testid="message-outbound-div"]',
        agent: '[data-testid="message-inbound-div"]',
        shopper: '[data-testid="message-outbound-div"]'
    },
    busy: '[class*="typing" i]',
    fileInput: 'input[data-testid="attachments-button-id"]'
})
