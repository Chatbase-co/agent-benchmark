// Development aid: watch a run folder and print one line per finished
// conversation that has audit findings (clean ones stay quiet).
//   bun scripts/watch-audit.ts runs/<id> [done-marker-file] [marker-text]
import { ConversationRecord } from '../src/domain/records.ts'
import { auditConversation } from '../src/stages/audit.ts'

const [dir, markerFile, markerText] = Bun.argv.slice(2)
if (!dir) throw new Error('usage: bun scripts/watch-audit.ts runs/<id>')
const seen = new Set<string>()
for await (const f of new Bun.Glob('conversations/*.json').scan({ cwd: dir })) seen.add(f)
let clean = 0
while (true) {
    for await (const f of new Bun.Glob('conversations/*.json').scan({ cwd: dir })) {
        if (seen.has(f)) continue
        seen.add(f)
        const parsed = ConversationRecord.safeParse(await Bun.file(`${dir}/${f}`).json().catch(() => null))
        if (!parsed.success) continue
        const findings = auditConversation(parsed.data)
        if (findings.length) console.log(`${parsed.data.id} (${parsed.data.vendor}): ${findings.map((x) => `${x.problem} @${x.steps.join(',')}`).join('; ')}`)
        else clean++
    }
    if (markerFile && markerText && (await Bun.file(markerFile).text().catch(() => '')).includes(markerText)) {
        console.log(`finished; ${clean} clean conversation(s) since the watch started`)
        break
    }
    await Bun.sleep(15_000)
}
