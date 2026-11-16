// Tidio is excluded and disclosed (stores/vendor-exclusions.json): its widget
// never loads in a browser that reports automation, and we don't hide it.
// The adapter stays so the check can be repeated.
import { closePopups, frameOf, makeAdapter, nudge } from './make.ts'

const INPUT = 'textarea#new-message-textarea'

export const tidio = makeAdapter({
    id: 'tidio',
    vendor: 'Tidio',
    names: ['Tidio', 'Lyro'],
    detects: /code\.tidio\.co|tidioChatApi/,
    async open(page) {
        await closePopups(page)
        await nudge(page)
        type Tidio = { tidioChatApi?: { open(): void; display?(show: boolean): void } }
        await page.waitForFunction(() => !!(window as unknown as Tidio).tidioChatApi, null, { timeout: 45_000 })
        // The chat frame only exists once the chat has been shown.
        const exists = await page.waitForSelector('#tidio-chat-iframe', { state: 'attached', timeout: 10_000 }).then(() => true, () => false)
        if (!exists) await page.evaluate(() => { const t = (window as unknown as Tidio).tidioChatApi; t?.display?.(true); t?.open() })
        let frame = await frameOf(page, '#tidio-chat-iframe', 30_000)
        const launcher = frame.locator('#button-body')
        if (await launcher.isVisible().catch(() => false)) await launcher.click({ timeout: 10_000 }).catch(() => {})
        else await page.evaluate(() => (window as unknown as Tidio).tidioChatApi?.open())
        await Bun.sleep(3_000)
        frame = await frameOf(page, '#tidio-chat-iframe')
        await frame.waitForSelector(INPUT, { timeout: 30_000 })
        const gated = await frame.evaluate(() => !!document.querySelector('.pre-chat input:not([disabled])') || !!(document.querySelector('#new-message-textarea') as HTMLTextAreaElement | null)?.readOnly)
        if (gated) throw new Error('chat asks for contact details before chatting')
        return { frame, input: frame.locator(INPUT), view: page.locator('#tidio-chat-iframe'), brand: [frame.locator('.chat-header img, .chat-header h2, .chat-header .operator-name, a[href*="tidio.com"]')] }
    },
    messages: { item: '#conversation-group .message', agent: '.message-operator', shopper: '.message-visitor' },
    busy: '#conversation-group .typing-indicator',
    fileInput: 'input[type="file"][name="attachment"]'
})
