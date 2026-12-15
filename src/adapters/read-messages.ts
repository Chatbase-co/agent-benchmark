import type { Frame, Page } from 'playwright'
import type { ChatMessage } from './types.ts'

export type MessageSelectors = {
    item: string
    agent?: string
    shopper?: string
    ignore?: string
    shadowHost?: string
    shopperText?: string
}

function readInPage(sel: MessageSelectors) {
    const root: ParentNode | null = sel.shadowHost ? (document.querySelector(sel.shadowHost)?.shadowRoot ?? null) : document
    if (!root) return []
    const priceRe = /(?:[$£€₹¥]|USD|EUR|GBP|CAD|AUD|NZD|EGP|AED|SAR|NOK|DKK|SEK)\s?\d[\d.,]*|\d[\d.,]*\s?(?:[$£€]|USD|EUR|GBP|CAD|AUD|EGP|kr|zł)/
    const plain = (el: Element): string => {
        if (el instanceof SVGElement) return ''
        if (el.shadowRoot) return [...el.shadowRoot.children].map(plain).filter(Boolean).join('\n')
        const own = (el as HTMLElement).innerText ?? el.textContent ?? ''
        const hosts = [...el.querySelectorAll('*')].filter((n) => n.shadowRoot)
        return [own, ...hosts.map(plain)].filter((t) => t.trim()).join('\n')
    }
    const stamp = /^(((.*\s)?[•·]\s)?(just now|today|yesterday|now|seen|not seen yet|\d+\s?(s|m|h|d|w|mins?|hrs?)|\d{1,2}[:.]\d{2}(\s?[ap]\.?m\.?)?|(\d+|a|an)\s?(s|secs?|seconds?|mins?|minutes?|m|h|hrs?|hours?)\s?ago|read|delivered|sent)|.{0,40}, (today|yesterday) at \d{1,2}[:.]\d{2}\s?([ap]\.?m\.?)?|\d{1,2}[:.]\d{2}\s?([ap]\.?m\.?)?\.? .{0,40} said:|.{1,60} (said|says):?|new messages?)$/i
    const textOf = (el: Element, alsoHide: Element[] = []) => {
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
        const productImage = (n: Element) =>
            [...n.querySelectorAll('img')].some((img) => {
                const r = img.getBoundingClientRect()
                return r.width >= 56 && r.height >= 56
            })
        const found = [...el.querySelectorAll('*')].filter(
            (n) => n !== el && productImage(n) && n.querySelector('a[href], button') && (n.textContent ?? '').trim().length < 220
        )
        const smallest = found.filter((n) => !found.some((m) => m !== n && n.contains(m)))
        const images = (n: Element) => [...n.querySelectorAll('img')].filter((img) => img.getBoundingClientRect().width >= 56).length
        const widen = (c: Element) => {
            let card = c
            while (!textTitle(card)) {
                const up = card.parentElement
                if (!up || up === el || images(up) !== 1 || (up.textContent ?? '').trim().length >= 220) break
                card = up
            }
            return card
        }
        return smallest.map(widen).map((c) => ({ el: c, card: readCard(c) }))
    }
    const cardLines = (c: Element) => textOf(c).split('\n').map((l) => l.trim()).filter(Boolean)
    const textTitle = (c: Element) => {
        const button = c.querySelector('button')?.textContent?.trim() || undefined
        return cardLines(c).find((l) => !priceRe.test(l) && l !== button)
    }
    const readCard = (c: Element) => {
        const lines = cardLines(c)
        const price = lines.find((l) => priceRe.test(l))?.match(priceRe)?.[0]
        const button = c.querySelector('button')?.textContent?.trim() || undefined
        const title = textTitle(c) ?? (c.querySelector('img') as HTMLImageElement | null)?.alt?.trim() ?? ''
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
    const deepAll = (r: ParentNode, s: string): Element[] => {
        const out = [...r.querySelectorAll(s)]
        for (const el of r.querySelectorAll('*')) if (el.shadowRoot) out.push(...deepAll(el.shadowRoot, s))
        return out
    }
    const matched = deepAll(root, sel.item)
    const items = matched.filter((el) => !matched.some((other) => other !== el && other.contains(el)))
    const list = items[0]?.parentElement?.getBoundingClientRect()
    const onRight = (el: Element) => {
        const boxes = [el, ...el.querySelectorAll('*')]
            .filter((n) => (n.textContent ?? '').trim() && n.getClientRects().length)
            .map((n) => n.getBoundingClientRect())
            .filter((r) => r.width > 0 && list && r.width < list.width * 0.95)
        const r = boxes.sort((a, b) => b.width - a.width)[0]
        if (!r || !list) return false
        const leftGap = r.left - list.left
        return leftGap > list.width * 0.15 && list.right - r.right < leftGap / 2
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
            const big = (n: Element) => {
                const r = n.getBoundingClientRect()
                return r.width >= 40 && r.height >= 40
            }
            const pictures = [...item.querySelectorAll('img, [style*="background-image"]')].filter((n) => big(n) && !cards.some((c) => c.el.contains(n)))
            return {
                role,
                text: textOf(item, cards.map((c) => c.el)),
                cards: cards.map((c) => c.card),
                links: [...item.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).href),
                photos: pictures.length
            }
        })
}

export async function readMessages(frame: Frame | Page, sel: MessageSelectors): Promise<ChatMessage[]> {
    return (await frame.evaluate(readInPage, sel)) as ChatMessage[]
}
