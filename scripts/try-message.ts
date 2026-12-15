import { adapterFor } from '../src/adapters/index.ts'
import { loadSites } from '../src/domain/sites.ts'
import { launchBrowser } from '../src/harness/browser.ts'
import { ask } from '../src/harness/ask.ts'

const [key, message, expect] = Bun.argv.slice(2)
if (!key || !message) throw new Error('usage: bun scripts/try-message.ts <site-key> "<message>" [reply text]')
const { sites } = await loadSites({ includeExcluded: true })
const site = sites.find((s) => s.key === key)
if (!site) throw new Error(`unknown site ${key}`)
const adapter = adapterFor(site.widget)
const browser = await launchBrowser()
const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' })).newPage()
await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
await page.waitForTimeout(3_000)
const widget = await adapter.open(page, site)
const first = await ask(widget, adapter, { text: message.split('||')[0]!.trim(), photo: Bun.env.PHOTO })
if (Bun.env.PHOTO) console.log('photo accepted:', first.photoAccepted)
let reply = first.reply
for (const next of message.split('||').slice(1)) {
    console.log('reply:', JSON.stringify(reply).slice(0, 400))
    reply = (await ask(widget, adapter, { text: next.trim() })).reply
}
console.log('reply:', JSON.stringify(reply, null, 1).slice(0, 1500))
console.log('messages():', JSON.stringify((await widget.messages()).map((m) => [m.role, m.text.slice(0, 80), m.cards.length])))
const needle = expect ?? reply.text.slice(0, 30)
if (needle) {
    const chain = await widget.frame.evaluate((n) => {
        const roots: ParentNode[] = [document]
        for (const el of document.querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot)
        for (const root of roots)
            for (const el of root.querySelectorAll('*')) {
                const own = [...el.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent ?? '').join(' ')
                if (!own.includes(n)) continue
                const out: string[] = []
                for (let x: Element | null = el, d = 0; x && d < 10; x = x.parentElement, d++)
                    out.push(`<${x.tagName.toLowerCase()} ${[...x.attributes].filter((a) => /^(data-|role|aria-|id|class)/.test(a.name)).map((a) => `${a.name}="${a.value.slice(0, 50)}"`).join(' ')}>`)
                return out.join('\n  ')
            }
        return 'reply text not found in the DOM'
    }, needle)
    console.log(`chain for "${needle}":\n  ${chain}`)
}
await page.screenshot({ path: `scripts/.last-try-${key}.png` }).catch(() => {})
await browser.close()
