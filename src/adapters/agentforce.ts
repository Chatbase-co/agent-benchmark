// Salesforce Agentforce, on Embedded Messaging.
import { frameOf, makeAdapter } from './make.ts'

export const agentforce = makeAdapter({
    id: 'agentforce',
    vendor: 'Agentforce',
    names: ['Agentforce', 'Salesforce', 'Einstein'],
    detects: /embeddedservice_bootstrap|embeddedMessaging|salesforce-scrt\.com|esw\.min\.js/,
    async open(page) {
        await page.waitForFunction(() => (window as unknown as { embeddedservice_bootstrap?: { utilAPI?: unknown } }).embeddedservice_bootstrap?.utilAPI, null, { timeout: 90_000 })
        await Bun.sleep(3_000)
        page.evaluate(() => (window as unknown as { embeddedservice_bootstrap: { utilAPI: { launchChat(): Promise<void> } } }).embeddedservice_bootstrap.utilAPI.launchChat()).catch(() => {})
        const frame = await frameOf(page, 'iframe#embeddedMessagingFrame')
        const input = frame.locator('textarea').first()
        // launchChat() doesn't always open it the first time: try again, and click the
        // site's own chat button ("Ask for Help") when it shows, like a visitor would.
        for (let i = 0; i < 6 && !(await input.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false)); i++) {
            const button = page.getByRole('button', { name: /^(ask for help|chat( with us| now)?|help)$/i }).first()
            if (await button.isVisible().catch(() => false)) await button.click({ timeout: 5_000 }).catch(() => {})
            else page.evaluate(() => (window as unknown as { embeddedservice_bootstrap: { utilAPI: { launchChat(): Promise<void> } } }).embeddedservice_bootstrap.utilAPI.launchChat()).catch(() => {})
        }
        await input.waitFor({ state: 'visible', timeout: 5_000 })
        // The greeting arrives in parts (privacy notice, then hello): wait until it stops
        // changing, so none of it is taken for the reply to the first message.
        let last = ''
        for (let quiet = 0, i = 0; quiet < 3 && i < 20; i++) {
            await Bun.sleep(1_500)
            const now = await frame.locator('.slds-chat-listitem_inbound').allInnerTexts().then((t) => t.join('|'), () => '')
            quiet = now && now === last ? quiet + 1 : 0
            last = now
        }
        return { frame, input, view: page.locator('iframe#embeddedMessagingFrame'), brand: [frame.locator('header img, header h2, .slds-avatar')] }
    },
    messages: {
        item: '.slds-chat-listitem_inbound, .slds-chat-listitem_outbound, .slds-chat-listitem_event',
        agent: '.slds-chat-listitem_inbound',
        shopper: '.slds-chat-listitem_outbound',
        ignore: '.slds-chat-message__meta, .slds-avatar, svg, .slds-assistive-text, .messageAccessible'
    },
    busy: '[class*="typing" i], .slds-chat-message__text_typing'
})
