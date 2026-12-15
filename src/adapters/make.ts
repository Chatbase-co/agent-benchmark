import type { Frame, Locator, Page } from 'playwright'
import type { Vendor } from '../domain/terms.ts'
import type { Intent } from './topics.ts'
import { type MessageSelectors, readMessages } from './read-messages.ts'
import type { ChatMessage, DocumentedCapability, VendorAdapter, Widget } from './types.ts'

export type Opened = {
    frame: Frame | Page
    input: Locator
    view: Locator
    brand?: Locator[]
}

export type AdapterSpec = {
    id: string
    vendor: Vendor
    names: string[]
    documented?: DocumentedCapability[]
    detects: RegExp
    open(page: Page, intent?: Intent): Promise<Opened>
    messages: MessageSelectors
    busy?: string
    busyText?: RegExp
    sendButton?: string
    fileInput?: string
    quietMs?: number
    beforeSend?(o: Opened): Promise<void>
}

export function makeAdapter(spec: AdapterSpec): VendorAdapter {
    return {
        id: spec.id,
        vendor: spec.vendor,
        names: spec.names,
        documented: spec.documented ?? [],
        quietMs: spec.quietMs,
        detects: (html) => spec.detects.test(html),
        async open(page, _site, intent) {
            const o = await spec.open(page, intent)
            const widget: Widget = {
                frame: o.frame,
                view: o.view,
                brand: o.brand ?? [],
                messages: async () => withoutBusyText(await readMessages(o.frame, spec.messages), spec.busyText),
                prepare: spec.beforeSend ? () => spec.beforeSend!(o) : undefined,
                async send(text) {
                    if (!(await o.input.isEditable({ timeout: 2_000 }).catch(() => false)) && spec.beforeSend) await spec.beforeSend(o)
                    if (!(await o.input.isEditable({ timeout: 2_000 }).catch(() => false)) && (await asksForDetails(o.frame)))
                        throw new Error('chat asks for contact details before answering')
                    if (!(await o.input.isEditable({ timeout: 1_000 }).catch(() => false)) && CLOSED_NOTICE.test(await o.frame.locator('body').innerText().catch(() => '')))
                        throw new Error('chat closed by the agent')
                    if (!(await o.input.isEditable({ timeout: 15_000 }).catch(() => false)))
                        throw new Error('chat closed by the agent (text box unusable, no notice)')
                    await o.input.fill(text)
                    await o.input.press('Enter', { timeout: 5_000 }).catch(() => {})
                    await sentOrThrow(o.input, async () => {
                        if (spec.sendButton) await o.frame.locator(spec.sendButton).first().click({ timeout: 5_000 }).catch(() => {})
                        if (await leftComposer(o.input)) return
                        await o.input.click().catch(() => {})
                        await o.input.press('ControlOrMeta+A').catch(() => {})
                        await o.input.press('Backspace').catch(() => {})
                        await o.input.pressSequentially(text, { delay: 15 })
                        await o.input.press('Enter')
                        await Bun.sleep(1_000)
                        if (spec.sendButton && !(await leftComposer(o.input))) await o.frame.locator(spec.sendButton).first().click({ timeout: 5_000 }).catch(() => {})
                    })
                },
                async attach(file) {
                    const input = o.frame.locator(spec.fileInput ?? 'input[type="file"]').first()
                    if ((await input.count()) > 0) {
                        await input.setInputFiles(file)
                        await Bun.sleep(2_500)
                        for (let i = 0; i < 30 && !(await o.input.isEditable({ timeout: 1_000 }).catch(() => false)); i++) await Bun.sleep(1_000)
                        if (!(await o.input.isEditable({ timeout: 1_000 }).catch(() => false))) throw new Error('photo upload never finished')
                        return true
                    }
                    return pasteOrDrop(o.frame, file)
                },
                async busy() {
                    if ((await o.input.isDisabled().catch(() => false)) === true) return true
                    if (spec.busyText && (await readMessages(o.frame, spec.messages).catch(() => [])).some((m) => m.role === 'agent' && m.text.split('\n').some((l) => spec.busyText!.test(l.trim())))) return true
                    if (!spec.busy) return false
                    const host = spec.messages.shadowHost
                    return o.frame.evaluate(
                        ([s, h]) => {
                            const root: ParentNode | null | undefined = h ? document.querySelector(h)?.shadowRoot : document
                            return !!root?.querySelector(s)
                        },
                        [spec.busy, host ?? ''] as const
                    )
                }
            }
            return widget
        }
    }
}

function withoutBusyText(messages: ChatMessage[], busyText?: RegExp): ChatMessage[] {
    if (!busyText) return messages
    return messages
        .filter((m) => m.role !== 'agent' || m.cards.length > 0 || !busyText.test(m.text.trim()))
        .map((m) => (m.role === 'agent' ? { ...m, text: m.text.split('\n').filter((l) => !busyText.test(l.trim())).join('\n').trim() } : m))
}

export const leftComposer = async (input: Locator) =>
    !(((await input.inputValue({ timeout: 1_000 }).catch(() => '')) || (await input.innerText({ timeout: 1_000 }).catch(() => ''))) ?? '').trim()

export async function sentOrThrow(input: Locator, tryButton: () => Promise<void>) {
    for (let i = 0; i < 10; i++) {
        if (await leftComposer(input)) return
        await Bun.sleep(300)
    }
    await tryButton()
    for (let i = 0; i < 10; i++) {
        if (await leftComposer(input)) return
        await Bun.sleep(300)
    }
    throw new Error('message was not sent: it is still in the text box')
}

const CLOSED_NOTICE = /\b(this conversation (has been|was) (closed|ended)|conversation (has )?ended|chat (has )?ended)\b/i

const DETAILS = 'input[type="email"], input[type="tel"], input[name*="name" i], input[name*="email" i], input[placeholder*="email" i], input[autocomplete="email"], input[autocomplete="name"]'
export async function asksForDetails(frame: Frame | Page): Promise<boolean> {
    return frame.locator(DETAILS).first().isVisible().catch(() => false)
}

export async function pasteOrDrop(frame: Frame | Page, file: string): Promise<boolean> {
    const bytes = (await Bun.file(file).bytes()).toBase64()
    const name = file.split('/').at(-1) ?? 'photo.jpg'
    const shows = () =>
        frame
            .evaluate(() => !!document.querySelector('img[src^="blob:"], img[src^="data:image"], [data-testid*="attachment" i], [class*="attachment" i] img'))
            .catch(() => false)
    const before = await shows()
    for (const how of ['paste', 'drop'] as const) {
        await frame
            .evaluate(
                ({ bytes, name, how }) => {
                    const data = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))
                    const dt = new DataTransfer()
                    dt.items.add(new File([data], name, { type: 'image/jpeg' }))
                    const target =
                        how === 'paste'
                            ? (document.querySelector('textarea, [contenteditable="true"]') as HTMLElement | null)
                            : (document.querySelector('[data-testid="drop-zone"], [class*="drop" i]') as HTMLElement | null)
                    if (!target) return
                    target.focus()
                    if (how === 'paste') target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
                    else for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }))
                },
                { bytes, name, how }
            )
            .catch(() => {})
        await Bun.sleep(2_500)
        if (!before && (await shows())) return true
    }
    return false
}

export async function until(page: Page, fn: () => unknown, timeout: number) {
    await page.waitForFunction(fn, null, { timeout, polling: 500 })
}

const ACCEPT_COOKIES = /^(accept( all)?( cookies)?|allow all( cookies)?|i agree|agree)$/i

export async function closePopups(page: Page) {
    const accept = page.getByRole('button', { name: ACCEPT_COOKIES }).first()
    if (await accept.isVisible().catch(() => false)) await accept.click({ timeout: 3_000 }).catch(() => {})
    else {
        const text = page.getByText(ACCEPT_COOKIES).first()
        if (await text.isVisible().catch(() => false)) await text.click({ timeout: 3_000 }).catch(() => {})
    }
    for (const name of [/^close( dialog| modal| popup)?$/i, /^no,? thanks?( you)?$/i]) {
        const button = page.getByRole('button', { name }).first()
        if (await button.isVisible().catch(() => false)) await button.click({ timeout: 3_000 }).catch(() => {})
    }
}

export async function nudge(page: Page) {
    await page.mouse.wheel(0, 600)
    await page.mouse.move(400, 400)
}

export async function frameOf(page: Page, selector: string, timeout = 30_000): Promise<Frame> {
    const handle = await page.waitForSelector(selector, { state: 'attached', timeout })
    const frame = await handle.contentFrame()
    if (!frame) throw new Error(`${selector} has no frame`)
    return frame
}
