// Answer keys for Image to checkout: the right product, price and options for
// each test photo. Read from stores/answer-keys (written by bench keys). A store
// with no keys there has none.
import { loadAnswerKeysFile } from '../stages/keys.ts'

export type AnswerKey = { id: string; product: string; price: string; options: string; photo: string; checked: boolean }

export async function answerKeysFor(site: string): Promise<AnswerKey[]> {
    const current = (await loadAnswerKeysFile())[site]
    if (!current?.length) return []
    const root = new URL('../../stores/answer-keys/', import.meta.url)
    return current.map((k) => ({ id: k.id, product: k.product, price: k.price, options: k.options, photo: Bun.fileURLToPath(new URL(k.photo, root)), checked: k.checked }))
}
