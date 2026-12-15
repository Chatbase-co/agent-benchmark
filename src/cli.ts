#!/usr/bin/env bun
import { loadSets, messageFor } from './domain/sets.ts'
import { loadSites } from './domain/sites.ts'
import { RunDir } from './lib/run-dir.ts'
import { addReview, auditStage } from './stages/audit.ts'
import { judgeStage } from './stages/judge.ts'
import { keysStage } from './stages/keys.ts'
import { reportStage } from './stages/report.ts'
import { drawStage } from './stages/draw.ts'
import { planConversations, runStage } from './stages/run.ts'
import { showConversation } from './stages/show.ts'
import { verifyStage } from './stages/verify.ts'

const USAGE = `usage:
  bench verify --sites <key,...>                     open each chat, send nothing
  bench plan   --sites <key,...> [--sets <id,...>]   list the messages a run would send
  bench keys   --sites <key,...>                     pick two test photos per store (Image to checkout)
  bench draw   --run <folder> --per-vendor <n> --seed <n> --verified <verify-run,...>   pick sites at random
  bench run    --sites <key,...> [--sets <id,...>] [--run <folder>] [--workers <n>]   n sites side by side, one window each
  bench audit  --run <folder>                                look for silent capture errors before judging
  bench review --run <folder> --id <conversation> --problem <start of problem> --note <why it is real>
  bench judge  --run <folder> [--only <conversation-id,...>] [--accept-audit yes]
  bench show   --run <folder> [--id <conversation-id>]       print a transcript with its scores
  bench report --run <folder>                                write results.json (scores, ranges, ranks) into the run folder`

function flags(args: string[]): Record<string, string> {
    const out: Record<string, string> = {}
    for (let i = 0; i < args.length; i++) {
        const a = args[i] ?? ''
        if (!a.startsWith('--')) throw new Error(`unexpected "${a}"\n${USAGE}`)
        const value = args[i + 1]
        if (value === undefined || value.startsWith('--')) throw new Error(`--${a.slice(2)} needs a value`)
        out[a.slice(2)] = value
        i++
    }
    return out
}
const list = (v?: string) => v?.split(',').map((s) => s.trim()).filter(Boolean)

const [stage, ...rest] = Bun.argv.slice(2)
const f = flags(rest)

switch (stage) {
    case 'verify': {
        const sites = list(f.sites)
        if (!sites?.length) throw new Error(`--sites is required\n${USAGE}`)
        const run = f.run ? new RunDir(f.run) : RunDir.fresh()
        console.log(`run folder: ${run.path}`)
        await verifyStage(run, sites)
        break
    }
    case 'plan': {
        const keys = list(f.sites)
        if (!keys?.length) throw new Error(`--sites is required\n${USAGE}`)
        const { sites } = await loadSites()
        const sets = await loadSets()
        const plans = await planConversations(sites.filter((s) => keys.includes(s.key)), list(f.sets))
        let total = 0
        for (const p of plans) {
            console.log(`\n${p.id}  (${p.set.lane}, ${p.set.title})`)
            p.set.steps.forEach((step, i) => {
                console.log(`  ${i + 1}. ${messageFor(step, { kind: p.site.kind, productType: p.site.productType })}${step.cart ? '  (cart)' : ''}${step.photo ? `  [photo: ${p.photo?.file.split('/').at(-1)}]` : ''}`)
            })
            total += p.set.steps.length
        }
        console.log(`\n${plans.length} conversations, ${total} scripted messages, plus up to ${sets.profile.maxAnswersPerStep} profile answers per step`)
        break
    }
    case 'keys': {
        const sites = list(f.sites)
        if (!sites?.length) throw new Error(`--sites is required\n${USAGE}`)
        await keysStage(sites)
        break
    }
    case 'draw': {
        if (!f.run || !f['per-vendor'] || !f.seed || !f.verified) throw new Error(`--run, --per-vendor, --seed and --verified are required\n${USAGE}`)
        await drawStage(new RunDir(f.run), { perVendor: Number(f['per-vendor']), seed: Number(f.seed), verified: list(f.verified) ?? [] })
        break
    }
    case 'run': {
        const sites = list(f.sites)
        if (!sites?.length) throw new Error(`--sites is required\n${USAGE}`)
        const run = f.run ? new RunDir(f.run) : RunDir.fresh()
        console.log(`run folder: ${run.path}`)
        await runStage(run, { sites, sets: list(f.sets), workers: f.workers ? Number(f.workers) : 1 })
        break
    }
    case 'audit': {
        if (!f.run) throw new Error(`--run is required\n${USAGE}`)
        const findings = await auditStage(new RunDir(f.run))
        process.exitCode = findings.length ? 1 : 0
        break
    }
    case 'review': {
        if (!f.run || !f.id || !f.problem || !f.note) throw new Error(`--run, --id, --problem and --note are required\n${USAGE}`)
        await addReview(new RunDir(f.run), { conversation: f.id, problem: f.problem, note: f.note, by: f.by ?? 'reviewer' })
        console.log(`recorded: ${f.id} accepted as real agent behaviour`)
        break
    }
    case 'judge': {
        if (!f.run) throw new Error(`--run is required\n${USAGE}`)
        await judgeStage(new RunDir(f.run), { only: list(f.only), acceptAudit: f['accept-audit'] === 'yes' })
        break
    }
    case 'report': {
        if (!f.run) throw new Error(`--run is required\n${USAGE}`)
        await reportStage(new RunDir(f.run))
        break
    }
    case 'show': {
        if (!f.run) throw new Error(`--run is required\n${USAGE}`)
        const run = new RunDir(f.run)
        const ids = f.id ? [f.id] : (await run.list('conversations')).map((p) => p.slice('conversations/'.length, -'.json'.length))
        for (const id of ids) console.log(`${await showConversation(run, id)}\n`)
        break
    }
    default:
        console.log(USAGE)
        process.exitCode = stage ? 1 : 0
}
