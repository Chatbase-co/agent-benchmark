import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'

export const launchBrowser = () => chromium.launch({ headless: Bun.env.BENCH_HEADLESS === '1' })

export const VIEWPORT = { width: 1366, height: 900 }

export type BrowserWindow = {
    context: BrowserContext
    newTab(timezone?: string): Promise<Page>
    close(): Promise<void>
}

export async function openWindow(browser: Browser, opts: { videoDir?: string } = {}): Promise<BrowserWindow> {
    const context = await browser.newContext({
        locale: 'en-US',
        viewport: VIEWPORT,
        ...(opts.videoDir ? { recordVideo: { dir: opts.videoDir, size: VIEWPORT } } : {})
    })
    const home = await context.newPage()
    const cdp = await context.newCDPSession(home)
    const touched = new Set<string>()
    context.on('request', (r) => {
        const origin = URL.parse(r.url())?.origin
        if (origin && origin !== 'null') touched.add(origin)
    })
    return {
        context,
        async newTab(timezone) {
            for (const p of context.pages()) if (p !== home) await p.close().catch(() => {})
            await context.clearCookies()
            for (const origin of touched) await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }).catch(() => {})
            touched.clear()
            const page = await context.newPage()
            if (timezone) await (await context.newCDPSession(page)).send('Emulation.setTimezoneOverride', { timezoneId: timezone }).catch(() => {})
            return page
        },
        close: () => context.close()
    }
}
