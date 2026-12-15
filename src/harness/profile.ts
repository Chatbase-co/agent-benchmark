import type { ProfileAnswer } from '../domain/sets.ts'
import { answerNamed, decide } from '../judge/decisions.ts'

export type ProfilePicker = (agentReply: string, sheet: ProfileAnswer[], alreadyGiven?: string[], lane?: string, shopperAsked?: string) => Promise<ProfileAnswer | null>

const NONE = 'none'

export function decisionsProfilePicker(general: ProfileAnswer[], fallback: ProfileAnswer): ProfilePicker {
    return async (agentReply, sheet, alreadyGiven = [], lane, shopperAsked) => {
        const options = [...sheet, ...general, fallback].filter((a) => !alreadyGiven.includes(a.id) && (!a.lanes || !lane || (a.lanes as string[]).includes(lane)))
        const asked = shopperAsked ? `What the shopper asked in this step:\n\n${shopperAsked}\n\n` : ''
        const r = await decide(`${asked}The shop assistant's last message to the shopper:\n\n${agentReply}`, [
            {
                type: 'choice',
                name: 'answer',
                instructions:
                    "Does the assistant's message ask or request something from the shopper (a question, or a request for details such as a list of things it needs)? If so, which of these is it about? Prefer the most specific match. Pick 'none' if it doesn't ask the shopper for anything, or only offers more help (\"Anything else?\", \"Can I help with something else?\"). Also pick 'none' when it only offers extra products the shopper didn't ask for in this step, such as add-ons, accessories or \"would you like to add this too?\": the shopper ignores those. Answer only questions the assistant needs answered to do what the shopper asked. Also pick 'none' for closing invitations such as \"let me know how you'd like to proceed\", \"would you like to explore more options or proceed?\" or a bare list of options with no question about them, and when the assistant is only giving information or saying it cannot do something.",
                choices: [
                    ...options.map((a) => ({ value: a.id, description: a.asksAbout })),
                    { value: NONE, description: 'Not a question to the shopper, or only offers more help.' }
                ]
            }
        ])
        const a = answerNamed(r, 'answer')
        if (!a || a.type !== 'choice' || a.choice === NONE) return null
        return options.find((x) => x.id === a.choice) ?? null
    }
}
