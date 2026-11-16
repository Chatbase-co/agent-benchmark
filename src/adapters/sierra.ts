// Sierra's chat lives in a shadow root under [data-sierra-chat-container].
import { closePopups, makeAdapter } from './make.ts'

const ROOT = '[data-sierra-chat-container]'

export const sierra = makeAdapter({
    id: 'sierra',
    vendor: 'Sierra',
    names: ['Sierra'],
    detects: /sierra\.chat|data-sierra|window\.sierra/,
    async open(page) {
        await page.waitForFunction(() => (window as unknown as { sierra?: { isInitialized?(): boolean } }).sierra?.isInitialized?.(), null, { timeout: 90_000 })
        await Bun.sleep(2_000)
        await closePopups(page)
        const launcher = page.getByRole('button', { name: 'Open chat' }).first()
        if (await launcher.isVisible().catch(() => false)) await launcher.click()
        else await page.evaluate(() => (window as unknown as { sierra: { openChatModal(): void } }).sierra.openChatModal())
        const input = page.locator(`${ROOT} [data-sierra-part="composer-input"]`)
        await input.waitFor({ state: 'visible', timeout: 30_000 })
        await closePopups(page)
        return { frame: page, input, view: page.locator(ROOT), brand: [page.locator(`${ROOT} [data-sierra-part="header"]`)] }
    },
    messages: {
        shadowHost: ROOT,
        item: '[data-sierra-part="transcript-list"] > :not([data-sierra-part="disclosure"])'
    },
    busy: '[data-sierra-part*="typing"], [data-sierra-part*="loading"]',
    fileInput: `${ROOT} input[type="file"]`
})
