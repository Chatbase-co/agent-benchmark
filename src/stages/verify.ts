// bench verify: open each site's chat like a visitor and check the adapter can
// read it. Sends no message, so it costs nobody anything.
import { launchBrowser, openWindow } from '../harness/browser.ts'
import { adapterFor } from '../adapters/index.ts'
import { loadSites } from '../domain/sites.ts'
import type { RunDir } from '../lib/run-dir.ts'

export type VerifyResult = {
    site: string
    url: string
    widgetInHtml: boolean
    lang: string | null
    chatOpened: boolean
    messagesRead: number
    greeting: string | null
    screenshot: string | null
    error: string | null
}

export async function verifyStage(run: RunDir, siteKeys: string[], log = console.log): Promise<VerifyResult[]> {
    const { sites } = await loadSites()
    const browser = await launchBrowser()
    const window = await openWindow(browser)
    const results: VerifyResult[] = []
    try {
        for (const key of siteKeys) {
            const site = sites.find((s) => s.key === key)
            if (!site) throw new Error(`unknown site "${key}"`)
            const adapter = adapterFor(site.widget)
            const page = await window.newTab(site.timezone)
            const r: VerifyResult = { site: key, url: site.url, widgetInHtml: false, lang: null, chatOpened: false, messagesRead: 0, greeting: null, screenshot: null, error: null }
            try {
                await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
                await page.waitForTimeout(3_000)
                r.widgetInHtml = adapter.detects(await page.content())
                r.lang = await page.evaluate(() => document.documentElement.lang || null)
                const widget = await adapter.open(page, site)
                r.chatOpened = true
                const messages = await widget.messages()
                r.messagesRead = messages.length
                r.greeting = messages.find((m) => m.role === 'agent')?.text.slice(0, 200) ?? null
                r.screenshot = `verify/${key}.png`
                await widget.view.screenshot({ path: `${run.path}/${r.screenshot}`, mask: widget.brand, maskColor: '#808080' })
            } catch (error) {
                r.error = String(error).split('\n')[0]?.slice(0, 200) ?? 'error'
            } finally {
                await page.close().catch(() => {})
            }
            results.push(r)
            log(`${key}: ${r.chatOpened ? `chat opened, ${r.messagesRead} message(s) read` : `chat did not open (${r.error})`}; widget in HTML: ${r.widgetInHtml}; lang: ${r.lang ?? '?'}`)
            if (r.greeting) log(`  greeting: "${r.greeting.replace(/\s+/g, ' ')}"`)
        }
    } finally {
        await browser.close()
    }
    await run.write('verify.json', { checkedAt: new Date().toISOString(), results })
    return results
}
