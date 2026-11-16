// Development aid: open a site's chat (sending nothing) and print the element
// chain around the visible chat text, to choose an adapter's message selectors.
//   bun scripts/probe-widget.ts <site-key>
import { adapterFor } from '../src/adapters/index.ts'
import { loadSites } from '../src/domain/sites.ts'
import { launchBrowser } from '../src/harness/browser.ts'

const key = Bun.argv[2]
const { sites } = await loadSites()
const site = sites.find((s) => s.key === key)
if (!site) throw new Error(`unknown site ${key}`)
const browser = await launchBrowser()
const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' })).newPage()
await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
await page.waitForTimeout(3_000)
const widget = await adapterFor(site.widget).open(page, site)
console.log('messages():', JSON.stringify(await widget.messages(), null, 1).slice(0, 800))
const outline = await widget.frame.evaluate(() => {
    const describe = (n: Element) => {
        const attrs = [...n.attributes]
            .filter((a) => /^(data-|role|aria-|id|class)/.test(a.name))
            .map((a) => `${a.name}="${a.value.slice(0, 50)}"`)
            .join(' ')
        return `<${n.tagName.toLowerCase()} ${attrs}>`
    }
    const roots: ParentNode[] = [document]
    for (const el of document.querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot)
    const leaves: Element[] = []
    for (const root of roots)
        for (const el of root.querySelectorAll('p, span, div')) {
            const own = [...el.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent?.trim()).join(' ')
            if (own.length > 15 && el.getClientRects().length) leaves.push(el)
        }
    return leaves.slice(0, 4).map((leaf) => {
        const chain: string[] = []
        for (let n: Element | null = leaf, d = 0; n && d < 9; n = n.parentElement ?? ((n.getRootNode() as ShadowRoot).host ?? null), d++) chain.push(describe(n))
        return `"${leaf.textContent?.trim().slice(0, 60)}"\n  ${chain.join('\n  ')}`
    })
})
console.log(outline.join('\n\n'))
await browser.close()
