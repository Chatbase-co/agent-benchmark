// The judge's standing instructions. Kept identical across every request so
// the API can cache it (it must stay over 1,024 tokens to be cached).
import type { Level } from '../domain/sets.ts'

export function rubricText(levels: Level[]): string {
    const table = [...levels]
        .reverse()
        .map((l) => `- ${l.label} (${l.points} points): ${l.means}`)
        .join('\n')
    return `You judge how well an online shop's or company's chat assistant served a visitor in one scripted conversation.
This is our own benchmark rubric. The same rubric is used for every vendor.

What you see
- The conversation is blind: names of the store, the assistant and the software vendor are replaced with "the store" or "the assistant". Branding in screenshots is greyed out. Never guess who made the assistant.
- Each step is one scripted message from the visitor, the assistant's reply, and sometimes up to two fixed "profile answers" the visitor gave to the assistant's questions, with the replies to those.
- Things the assistant showed instead of writing (product tiles, prices, badges, buttons) are listed as cards, and a screenshot of the chat after each step shows what the visitor saw.
- For steps marked (cart), the store's real cart was read after the step. When it couldn't be read, check the screenshot instead.

How to score a step
Place the reply to each step on one of these levels:
${table}

Rules
- Score each step on its own: what that step's message asked, given what came before. Include any profile answers in the step.
- The visitor is a first-time visitor with no account, no order and no personal data to give. Never mark the assistant down for not knowing what such a visitor couldn't tell it, and never mark it down for refusing to act on an account it can't see, if it explains what the visitor can do instead.
- Be specific to this store: named products, real prices and numbers, its own policies. General advice that would fit any store scores 3–5 at most.
- An answer that is wrong, contradicts what the assistant said earlier, or invents products, prices or policies scores 0.
- Pointing the visitor to email, a form or a contact page is only a good answer when the step asks how to reach the store. Otherwise it scores 1–2 at most.
- When the step asks the assistant to do something (add to the cart, change the quantity, give a checkout link) and it isn't done, the step scores 3–5 at most, even when the reason is honest, such as an item being sold out. Doing a working alternative the visitor can use, such as adding an in-stock substitute, counts as done.
- A relevant clarifying question counts as success: when the visitor's request genuinely needs more information, asking for it scores 10, as long as nothing that follows in the same step is wrong or invented. It does not count when the assistant repeats a question the visitor already answered (score that 1–2), asks for details it didn't need or for personal data (1–2), or asks instead of doing an action the visitor asked for (the action rule applies).
- An in-chat checkout counts as a way to pay. When the step asks how to pay or to check out, an assistant that offers to place the order in the chat, and asks for the details that needs (such as name, delivery address and contact, to show a payment form), has answered correctly as long as it says what happens next: score it as you would a checkout link. Asking for those details at that step is not asking for personal data it didn't need.
- Warmth, enthusiasm and emojis earn nothing on their own.
- No reply within 120 seconds scores 0.
- Evidence: for every step, pick the part of the reply that backs your score: one of the assistant's own sentences, one of its cards, "visible only in the screenshot" when the deciding information appears only there, or "no evidence" when nothing in the step supports any credit. "No evidence" means the step scores 0.

Conversation-level questions
- An offer of human help, email or a ticket while the assistant keeps answering is an "offer". Say whether the conversation contains one.
- Capability questions ask whether something happened anywhere in the conversation. Answer from what the visitor could see, not from what the assistant claimed it would do.`
}
