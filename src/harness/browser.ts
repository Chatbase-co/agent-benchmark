// Runs use a visible browser window by default. Some widget loaders (Intercom's,
// for one) skip browsers that call themselves "HeadlessChrome", and we never
// disguise automation, so a real window is the honest way to see what a visitor sees.
// BENCH_HEADLESS=1 runs without windows, for adapters that don't need one.
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'

export const launchBrowser = () => chromium.launch({ headless: Bun.env.BENCH_HEADLESS === '1' })

export const VIEWPORT = { width: 1366, height: 900 }

/**
 * One window for a whole job, with each conversation in its own tab. Every new tab
 * starts as a first-time visitor: before it opens, the window's cookies are cleared
 * and so is all storage of every origin the earlier tabs touched (the site's and the
 * chat widget's own), so no chat or session carries over from one conversation to the next.
 */
export type BrowserWindow = {
    context: BrowserContext
    /** A fresh tab in the site's timezone. Only one conversation tab is open at a time. */
    newTab(timezone?: string): Promise<Page>
    close(): Promise<void>
}

export async function openWindow(browser: Browser, opts: { videoDir?: string } = {}): Promise<BrowserWindow> {
    const context = await browser.newContext({
        locale: 'en-US',
        viewport: VIEWPORT,
        ...(opts.videoDir ? { recordVideo: { dir: opts.videoDir, size: VIEWPORT } } : {})
    })
    // A blank tab that stays open keeps the window between conversations and runs the clean-up.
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
