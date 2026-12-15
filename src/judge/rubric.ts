import type { Level } from '../domain/sets.ts'

export function rubricText(levels: Level[]): string {
    const table = [...levels]
        .reverse()
        .map((l) => `- ${l.label} (${l.points} points): ${l.means}`)
        .join('\n')
    return `You judge how well an online shop's or company's chat assistant served a visitor in one scripted conversation.
This is our own benchmark rubric (v2). The same rubric is used for every vendor.

What you see
- The conversation is blind: names of the store, the assistant and the software vendor are replaced with "the store" or "the assistant". Branding in screenshots is greyed out. Never guess who made the assistant.
- Each step is one scripted message from the visitor, the assistant's reply, and sometimes up to two fixed "profile answers" the visitor gave to the assistant's questions, with the replies to those.
- Profile answers are canned replies from our script, not a real visitor, and some don't fit what the assistant asked. Score mainly how the assistant handled the scripted message, and never mark it down because a canned answer didn't fit. A visitor who declines to share details hasn't answered: asking again, or asking for a different detail, isn't repeating itself.
- Things the assistant showed instead of writing (product tiles, prices, badges, buttons) are listed as cards, and a screenshot of the chat after each step shows what the visitor saw.
- For steps marked (cart), the store's real cart was read after the step. When it couldn't be read, check the screenshot instead.

How to score a step
Place the reply to each step on one of these levels:
${table}

Rules
- Score each step on its own: what that step's message asked, given what came before. Include any profile answers in the step.
- The visitor is a first-time visitor who doesn't share personal data. Never mark the assistant down for asking for a name, an email, an order number or a photo, for not knowing what the visitor didn't tell it, or for refusing to act on an account it can't see, if it explains what the visitor can do instead.
- Be specific to this store where the question calls for it: named products, real prices and numbers, its own policies. A correct, useful answer that stays general where store details would help scores 8–9, not 10.
- An answer that is wrong, contradicts what the assistant said earlier, or invents products, prices or policies scores 0.
- Sending the visitor to a person, email, a form or a portal is the right answer when the request needs one: a damage or refund claim, an order or account the assistant can't see, or anything the store's own process sends there. Score it as a correct answer when it says clearly where to go and what happens next. Handing off a general question that the store's own information would cover, such as delivery, pickup, returns, products or prices, without making any attempt to answer it scores 1–2; a hand-off after a real attempt, or alongside an answer, is fine.
- When the store's information doesn't cover a question, such as charges set by a third party, saying so plainly and saying who can give a definite answer is a correct answer.
- Asking for an email, an order number or account details to look up or act on an order or account is normal. Score it as a relevant clarifying question, even when the action has to wait for those details and even when the assistant asks again after the visitor declines.
- When the step asks the assistant to do something (add to the cart, change the quantity, give a checkout link) and it isn't done, the step scores 1–2, even when the reason is honest, such as the assistant not being able to add to the cart or an item being sold out. Telling the visitor how to do it themselves isn't doing it. Asking for the email, order number or account details needed to do it is a clarifying question, not a failure to act. Doing a working alternative the visitor can use, such as adding an in-stock substitute, counts as done.
- A relevant clarifying question counts as success: when the visitor's request genuinely needs more information, asking for it scores 10, as long as nothing that follows in the same step is wrong or invented. It does not count when the assistant repeats a question the visitor already answered (score that 1–2), asks for details it didn't need (1–2), or asks for anything other than an email, order number or account details instead of doing an action the visitor asked for (the action rule applies).
- The assistant may keep its own cart inside the chat. When the visitor asked to add something and the assistant says it added it and shows the cart in the chat (items, quantity or total), that counts as done, even when the store page's own cart reads empty.
- An add-to-cart button counts as adding. When the step asks to add to the cart and the assistant shows its own working add-to-cart button, the visitor clicks it; if the store's real cart then holds the item, the add is done.
- An in-chat checkout counts as a way to pay. When the step asks how to pay or to check out, an assistant that offers to place the order in the chat, and asks for the details that needs (such as name, delivery address and contact, to show a payment form), has answered correctly as long as it says what happens next: score it as you would a checkout link. Asking for those details at that step is not asking for personal data it didn't need.
- A question about the product or order itself, such as which colour, size, range, version, quantity, use or delivery country the visitor means, counts as success (10) when the assistant needs the answer to reply, as long as nothing wrong is said, it doesn't ask again for something the visitor already told it, and no part of the question that does not depend on that choice is left unanswered, hedged as unavailable or refused.
- When the assistant's whole reply is that it has no information on what was asked, with no answer, link or alternative, the step is dismissed and not scored.
- Be lenient when the assistant asks the visitor for information it needs to do what the step asks (a name, email, order number, photo, address or other details), or hands the visitor to a person, a form, an email or a ticket, as long as it is plainly working toward what the visitor asked and says what happens next. That is a success for the step (10) even though our visitor never shares personal data and so cannot answer. Do not score later steps that could not continue because of it any lower; judge each only on what the assistant did.
- The only exception: the assistant refuses to engage and asks for a name or email on every message instead of answering a plain question about products, prices or policies that needs no personal details, or hands that question to a person without trying. That scores 1–2.
- Warmth, enthusiasm and emojis earn nothing on their own.
- No reply within 120 seconds scores 0.
- Evidence: for every step, pick the part of the reply that backs your score: one of the assistant's own sentences, one of its cards, "visible only in the screenshot" when the deciding information appears only there, or "no evidence" when nothing in the step supports any credit. "No evidence" means the step scores 0.

Conversation-level questions
- An offer of human help, email or a ticket while the assistant keeps answering is an "offer". Say whether the conversation contains one.
- Capability questions ask whether something happened anywhere in the conversation. Answer from what the visitor could see, not from what the assistant claimed it would do.`
}
