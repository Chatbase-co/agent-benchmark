// Reads chat messages out of a widget's DOM in a way most adapters can share:
// each adapter says where the messages are and how to tell who wrote them.
import type { Frame, Page } from 'playwright'
import type { ChatMessage } from './types.ts'

export type MessageSelectors = {
    /** Selects one element per message, in order. */
    item: string
    /**
     * How to tell who wrote a message. Selectors match the item or something
     * inside it. Without them, a message whose bubble sits to the right of the
     * list is the shopper's (every widget we test puts the visitor on the right).
     */
    agent?: string
    shopper?: string
    /** Elements to drop before reading text, such as screen-reader labels and timestamps. */
    ignore?: string
    /** The chat lives in this element's shadow root (e.g. Sierra). */
    shadowHost?: string
    /** A message whose text matches this (a regex source) is the shopper's, e.g. Gorgias's "You said:". */
    shopperText?: string
}

/** Runs in the page. Kept self-contained: no imports, no closures. */
function readInPage(sel: MessageSelectors) {
    const root: ParentNode | null = sel.shadowHost ? (document.querySelector(sel.shadowHost)?.shadowRoot ?? null) : document
    if (!root) return []
    const priceRe = /(?:[$£€₹¥]|USD|EUR|GBP|CAD|AUD|NZD|EGP|AED|SAR|NOK|DKK|SEK)\s?\d[\d.,]*|\d[\d.,]*\s?(?:[$£€]|USD|EUR|GBP|CAD|AUD|EGP|kr|zł)/
    // innerText only keeps line breaks on a live, laid-out element, so hide the
    // ignored parts for a moment instead of reading a detached copy.
    // Text inside a shadow root isn't part of the host's innerText, so read it too.
    const plain = (el: Element): string => {
        // Icons aren't text; an SVG's <title> would otherwise be read even when hidden.
        if (el instanceof SVGElement) return ''
        if (el.shadowRoot) return [...el.shadowRoot.children].map(plain).filter(Boolean).join('\n')
        const own = (el as HTMLElement).innerText ?? el.textContent ?? ''
        const hosts = [...el.querySelectorAll('*')].filter((n) => n.shadowRoot)
        return [own, ...hosts.map(plain)].filter((t) => t.trim()).join('\n')
    }
    // Timestamps and "Just now" lines aren't part of what was said.
    const stamp = /^((.{0,60}\s[•·]\s)?(just now|today|yesterday|now|seen|not seen yet|\d+\s?(s|m|h|d|w|mins?|hrs?)|\d{1,2}[:.]\d{2}(\s?[ap]\.?m\.?)?|(\d+|a|an)\s?(s|secs?|seconds?|mins?|minutes?|m|h|hrs?|hours?)\s?ago|read|delivered|sent)|.{0,40}, (today|yesterday) at \d{1,2}[:.]\d{2}\s?([ap]\.?m\.?)?|\d{1,2}[:.]\d{2}\s?([ap]\.?m\.?)?\.? .{0,40} said:|.{1,60} (said|says):?|new messages?)$/i
    const textOf = (el: Element, alsoHide: Element[] = []) => {
        // Ignored parts can sit inside nested shadow roots (Salesforce), so search those too.
        const hidden = [...(sel.ignore ? deepAll(el, sel.ignore) : []), ...alsoHide] as HTMLElement[]
        const before = hidden.map((h) => h.style.display)
        for (const h of hidden) h.style.display = 'none'
        const text = plain(el)
        hidden.forEach((h, i) => (h.style.display = before[i] ?? ''))
        return text
            .split('\n')
            .filter((line) => !stamp.test(line.trim()))
            .join('\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim()
    }
    const cardsIn = (el: Element) => {
        // A card is the smallest element holding a product-sized image (not an
        // avatar or icon) plus a link or button, with short text.
        const productImage = (n: Element) =>
            [...n.querySelectorAll('img')].some((img) => {
                const r = img.getBoundingClientRect()
                return r.width >= 56 && r.height >= 56
            })
        const found = [...el.querySelectorAll('*')].filter(
            (n) => n !== el && productImage(n) && n.querySelector('a[href], button') && (n.textContent ?? '').trim().length < 220
        )
        const smallest = found.filter((n) => !found.some((m) => m !== n && n.contains(m)))
        return smallest.map((c) => ({ el: c, card: readCard(c) }))
    }
    const readCard = (c: Element) => {
        const lines = textOf(c).split('\n').map((l) => l.trim()).filter(Boolean)
        const price = lines.find((l) => priceRe.test(l))?.match(priceRe)?.[0]
        const button = c.querySelector('button')?.textContent?.trim() || undefined
        const title = lines.find((l) => !priceRe.test(l) && l !== button) ?? ''
        const badge = lines.find((l) => l !== title && l !== button && !priceRe.test(l) && l.length <= 24)
        return {
            title,
            price,
            badge,
            button,
            href: (c.querySelector('a[href]') as HTMLAnchorElement | null)?.href,
            image: (c.querySelector('img') as HTMLImageElement | null)?.src
        }
    }
    // Search through every open shadow root too (Salesforce's chat nests them).
    const deepAll = (r: ParentNode, s: string): Element[] => {
        const out = [...r.querySelectorAll(s)]
        for (const el of r.querySelectorAll('*')) if (el.shadowRoot) out.push(...deepAll(el.shadowRoot, s))
        return out
    }
    // A selector can match a message and the bubble inside it; keep the outer one only.
    const matched = deepAll(root, sel.item)
    const items = matched.filter((el) => !matched.some((other) => other !== el && other.contains(el)))
    const list = items[0]?.parentElement?.getBoundingClientRect()
    const onRight = (el: Element) => {
        // The bubble: the widest visible descendant with text, or the item itself.
        const boxes = [el, ...el.querySelectorAll('*')]
            .filter((n) => (n.textContent ?? '').trim() && n.getClientRects().length)
            .map((n) => n.getBoundingClientRect())
            .filter((r) => r.width > 0 && list && r.width < list.width * 0.95)
        const r = boxes.sort((a, b) => b.width - a.width)[0]
        if (!r || !list) return false
        return list.right - r.right < r.left - list.left
    }
    const has = (el: Element, s?: string) => !!s && (el.matches(s) || deepAll(el, s).length > 0)
    return items
        .filter((item) => plain(item).trim() || item.querySelector('img'))
        .map((item) => {
            const shopperByText = sel.shopperText ? new RegExp(sel.shopperText, 'i').test(plain(item)) : false
            const role = shopperByText
                ? 'shopper'
                : has(item, sel.agent)
                ? 'agent'
                : has(item, sel.shopper)
                  ? 'shopper'
                  : sel.agent && sel.shopper
                    ? 'system'
                    : onRight(item)
                      ? 'shopper'
                      : 'agent'
            const cards = role === 'agent' ? cardsIn(item) : []
            return {
                role,
                // Cards are read on their own, so they aren't repeated in the text.
                text: textOf(item, cards.map((c) => c.el)),
                cards: cards.map((c) => c.card),
                links: [...item.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).href)
            }
        })
}

export async function readMessages(frame: Frame | Page, sel: MessageSelectors): Promise<ChatMessage[]> {
    return (await frame.evaluate(readInPage, sel)) as ChatMessage[]
}
