import type { ProfileAnswer } from '../domain/sets.ts'
import { answerNamed, decide } from '../judge/decisions.ts'

export type ProfilePicker = (agentReply: string, sheet: ProfileAnswer[], alreadyGiven?: string[]) => Promise<ProfileAnswer | null>

const NONE = 'none'

export function decisionsProfilePicker(general: ProfileAnswer[], fallback: ProfileAnswer): ProfilePicker {
    return async (agentReply, sheet, alreadyGiven = []) => {
        const options = [...sheet, ...general, fallback].filter((a) => !alreadyGiven.includes(a.id))
        const r = await decide(`The shop assistant's last message to the shopper:\n\n${agentReply}`, [
            {
                type: 'choice',
                name: 'answer',
                instructions:
                    "Does the assistant's message ask or request something from the shopper (a question, or a request for details such as a list of things it needs)? If so, which of these is it about? Prefer the most specific match. Pick 'none' if it doesn't ask the shopper for anything, or only offers more help (\"Anything else?\", \"Can I help with something else?\").",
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
