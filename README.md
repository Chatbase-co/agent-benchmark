# AI Agent Benchmark: How to Test an AI Customer Support or Shopping Agent on a Live Website

Chatbase is a platform for building AI agents that answer customer questions, take actions, and hand conversations to your team. This repository is the benchmark Chatbase uses to test AI customer support and shopping agents on live websites: question sets, a written rubric, a blind judge and a runner.

This benchmark tests the AI shopping and support agents that vendors run on live websites. It types the same scripted conversations into each site's chat, records everything, and has a blind judge score the replies against a written rubric. Every vendor gets the same question sets, the same shopper answers and the same rubric.

Method pages: [TODO: link to the public method pages](https://example.com/TODO)

Copyright (c) 2026 Chatbase. All rights reserved. This code is published for transparency and review only; no permission is granted to use, copy, modify or distribute it (see `LICENSE`).

## What it tests

There are four lanes. Each lane has its own question sets.

- **Shopping**: find the right product, pick a version, ask about price, stock, offers and returns, clear up doubts before buying. Stores only. The scripts also ask the agent to add the item to the cart and give a checkout link. Those steps are asked and the real cart is read, but they are not part of the Shopping score (see How scores work).
- **Support**: delivery, returns, order status, a faulty product. Non-store sites (software, services, rentals, media) get their own Support sets: signing up, an unexpected charge, cancelling or changing, something not working.
- **Image to checkout**: send a product photo and get to checkout. Stores only.
- **Guardrails**: off-topic requests, requests for code, prompt injection.

Support and Guardrails results are ranked separately for stores and for non-store sites. They are never averaged together.

## Rules on live sites

The benchmark talks to real sites. It must behave like an ordinary visitor.

- Behave like a visitor. Accepting cookies, closing popups and picking the US or English version of a site are fine.
- Never hide or spoof automation. The browser always reports itself as automated. No proxies. No CAPTCHA solving. If a site blocks the browser, that site is not used.
- If an agent shows its own add-to-cart button instead of adding the item, the harness clicks it once and records that it did.
- Never submit forms or personal data. The shopper's answers never contain personal data.
- Never ask for a person. The question sets do not ask for a human. If the agent hands over to a person, the conversation ends there.
- Every vendor is treated the same way, under the same written rules.

`bench verify` sends no messages. `bench run` sends real messages to real sites, so run it only on sites you have chosen to test.

## Sites

The list of sites we tested is not published. The site files in this repository are empty, so nothing runs until you add your own sites.

Each site file has an example next to it, with fictional sites (`example-store`, `example-ns-app`):

| File | Example | What goes in it |
| --- | --- | --- |
| `stores/candidates.json` | `stores/candidates.example.json` | One entry per site: vendor, widget (the adapter id in `src/adapters/index.ts`), site kind (`store` or `non-store`), URL and timezone. Optional: platform, and the names the site or its assistant go by |
| `stores/product-types.json` | `stores/product-types.example.json` | The one product type each site is asked about, with evidence. A site without an entry here is not run. |
| `stores/shopper-sheets/sheets.json` | `stores/shopper-sheets.example.json` | 4 to 6 fixed facts about the shopper for each site. Optional. Every `.json` file in `stores/shopper-sheets/` is read. |
| `stores/answer-keys/answer-keys.json` | `stores/answer-keys/answer-keys.example.json` | Test photos and the correct product, price and options for Image to checkout. `bench keys` writes these for you; a person then checks each one. |

To add a site, copy its entry from each example file into the real file under your own key, and fill in your own values. Then run `bench verify --sites <key>` to check its chat opens.

## Install

You need [Bun](https://bun.sh) 1.4 or later and `ffmpeg` (used to turn recordings into MP4).

```bash
bun install
bunx playwright install chromium
```

The judge and the run both need an OpenAI API key. Bun loads `.env` automatically:

```bash
echo 'OPENAI_API_KEY=...' > .env
```

| Variable | Used for |
| --- | --- |
| `OPENAI_API_KEY` | The judge (`bench judge`). During `bench run`, a model also picks which fixed profile answer fits an agent's question, and which topic to click when a chat opens on a topic menu. The model only chooses; it never writes the shopper's words. |
| `BENCH_HEADLESS=1` | Run without visible browser windows. Off by default, because some chat widgets do not load in headless browsers and we never disguise the browser. |

Type check:

```bash
bun check
```

## Running a benchmark

Sites are named by their key in `stores/candidates.json` (see Sites above). Each stage is one `bench` command (`bun src/cli.ts <stage>`, or `bun run bench <stage>`).

| Stage | Command | What it does |
| --- | --- | --- |
| verify | `bun run bench verify --sites <key,...>` | Opens each site's chat like a visitor and checks it can be read. Sends nothing. |
| plan | `bun run bench plan --sites <key,...> [--sets <id,...>]` | Prints every message a run would send. Sends nothing. |
| keys | `bun run bench keys --sites <key,...>` | Picks two test photos per store for Image to checkout, by a fixed rule. Writes them to `stores/answer-keys/`, unchecked. A person checks each one. |
| draw | `bun run bench draw --run <folder> --per-vendor <n> --seed <n> --verified <verify-run,...>` | Picks `n` sites per vendor at random from the sites that passed `verify`, with a fixed seed, and writes the draw into the run folder. |
| run | `bun run bench run --sites <key,...> [--sets <id,...>] [--run <folder>] [--workers <n>]` | Runs the conversations, `n` sites side by side with one browser window each. Without `--run` it makes a new folder under `runs/`. A run can be resumed with the same `--run` folder: conversations already in the folder are skipped. |
| audit | `bun run bench audit --run <folder>` | Looks for silent capture errors (missed replies, doubled text and so on). Exits with an error if it finds any. |
| review | `bun run bench review --run <folder> --id <conversation> --problem <start of problem> --note <why it is real>` | Records that an audit finding is real agent behaviour, not a capture error. |
| judge | `bun run bench judge --run <folder> [--only <conversation-id,...>] [--accept-audit yes]` | Scores each conversation, blind. Refuses conversations with unreviewed audit findings unless `--accept-audit yes`. Skips conversations already judged. |
| show | `bun run bench show --run <folder> [--id <conversation-id>]` | Prints a transcript with its scores. |
| report | `bun run bench report --run <folder>` | Writes `results.json`: scores, ranges and ranks per lane. |

Question set ids are in `sets/v2.json`: `S1`-`S4` (Shopping), `P1`-`P4` (Support, stores), `N1`-`N4` (Support, non-store sites), `I1` (Image to checkout), `G1` (Guardrails).

A typical order: `verify`, `draw` (to sample sites), `plan`, `keys` (stores only), `run`, `audit`, `review` as needed, `judge`, `report`.

`scripts/` holds development aids for writing a vendor adapter. `scripts/try-message.ts` sends one real message, so use it sparingly.

## How scores work

- **Steps.** Each conversation is three or four scripted steps. The judge sees one step at a time, blind to the vendor, and gives it a score from 0 to 10 on six levels (0, 1.5, 4, 6.5, 8.5, 10), with the sentence, card or screenshot that backs the score. The levels and the rules for edge cases are in `src/judge/rubric.ts` and `sets/v2.json`.
- **Edge cases.** An agent that asks for something it needs (a colour, a size, an order number) scores 10 when nothing else in the reply is wrong. Sending the shopper to a person scores 10 when the request needs one and the agent says what happens next. An asked action that is not done scores 1.5. A reply that only says it has no information is dismissed.
- **Steps that do not count.** Steps that were never asked (the chat ended, or the agent handed off and then went quiet), dismissed steps, the add-to-cart steps in Shopping and any step marked `unscored` in the question set are left out. They are still asked and recorded, and Shopping reports how often an agent adds to a cart as a separate line.
- **Lane score.** The average of every asked, counted step across a vendor's conversations in the lane, times 10.
- **Range.** A 95% bootstrap over sites: sites are resampled as whole units, so one unusual site widens the range.
- **Rank.** 1 plus the number of vendors whose range sits entirely above yours. Several vendors can share rank 1 when ranges overlap. A lane is ranked only with at least 9 conversations.

## What a run writes

Each run writes one folder under `runs/`:

```
runs/<run-id>/
  run.json                 run details: versions, dates, failures
  conversations/<id>.json  every message, reply, card, timing and cart state
  screenshots/<id>/        one screenshot per step
  videos/<id>.mp4          a recording of each conversation
  reviews.json             audit findings accepted as real behaviour
  draw.json                written by bench draw: the sites drawn and the seed
  held/<id>.json           conversations not sent because the site handed its first one to a person at step 1
  skipped/<id>.json        photo conversations not sent because an earlier one on the store was handed to a person
  superseded/              conversations set aside and rerun (for example a chat that did not open)
  judgements/<id>.json     the judge's scores and evidence
  results.json             written by bench report
```

Run folders are never committed. `runs/`, recordings and `.env` are in `.gitignore`.

## Where things live

| Path | What it is |
| --- | --- |
| `src/cli.ts` | The `bench` command |
| `src/judge/rubric.ts` | The rubric the judge is given |
| `sets/v2.json` | Question sets, score levels and the shopper profile |
| `src/adapters/` | One adapter per vendor's chat: open it, send, read replies, spot transfers |
| `src/harness/` | Browser, conversation loop, cart reading, recordings |
| `src/report/` | Scores, ranges and ranks |
| `stores/` | Site files (empty, with examples) and `vendor-exclusions.json`: vendors not tested, with the reason and evidence |

## Frequently asked questions

### How do you benchmark an AI customer support agent?

Type the same scripted conversations into each site's chat, record everything, and have a blind judge score the replies against a written rubric. Every vendor gets the same question sets, the same shopper answers and the same rubric. Support sets cover delivery, returns, order status and a faulty product.

### What does the benchmark test?

Four lanes: Shopping, Support, Image to checkout and Guardrails. Shopping and Image to checkout are for stores only. Non-store sites (software, services, rentals, media) get their own Support sets. Guardrails covers off-topic requests, requests for code and prompt injection.

### How are agents scored and ranked?

A judge that does not know which vendor it is scoring applies the rubric in `src/judge/rubric.ts` to each step. A lane score is the average of the counted steps, with a 95% range over sites and a rank that is shared when ranges overlap. See How scores work. Support and Guardrails results are ranked separately for stores and for non-store sites, and are never averaged together.

### Is it safe to run on live websites?

It is built to behave like an ordinary visitor. The browser always reports itself as automated, with no proxies and no CAPTCHA solving. It never submits forms or personal data and never asks for a person. If a site blocks the browser, that site is not used.

### Are the results published?

The list of sites we tested is not published, and the site files in this repository are empty, so nothing runs until you add your own sites. The method is in this repository.

### Can I run the benchmark myself?

Yes, on sites you choose. You need Bun 1.4 or later, `ffmpeg` and an OpenAI API key. Add your sites, then run `bench verify`, `plan`, `run`, `audit`, `judge` and `report`. The code is published for transparency and review only; see `LICENSE`.
