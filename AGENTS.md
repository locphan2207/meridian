# Meridian

A market terminal: quotes, an option chain, a market map, and a screener over real upstreams. The signature feature is **Signal Read** — eleven independent checks on a name reduced to one English sentence with a stance and a conviction count.

SvelteKit 5 (runes), TypeScript, `adapter-node`. Client-rendered SPA plus a thin API. Pure logic is unit-tested with Vitest.

```bash
npm run dev
npm run check          # svelte-check
npm run test           # vitest — $lib/domain, and accounts against in-memory drivers
npm run check:api      # live upstreams — ~200 real requests, never in CI
npm run check:ui       # renders the app in a real engine
npm run design:snapshot
npm run plus:shots     # the Plus showcases' product shots, into static/plus/
npm run brand:images   # the link card and home-screen icons, into static/
```

## Core rules

- Keep `lib/domain/` free of Svelte imports so business logic stays callable from tests and scripts.
- Keep `$lib/server/` server-only; the client and server meet only at the wire contract in `src/lib/data/api.ts`.
- Absent means absent: use optional fields (`undefined`, not `0`) for missing upstream values and render absence as an em dash (distinct from loading skeletons and `partial` failures).
- Pass numbers, not formatted strings, and use `YYYY-MM-DD` for dates in JSON so formatting stays in the display layer.
- Reject invalid inputs (malformed symbol, unknown `range`, non-ISO `expiry`) with `404` instead of quietly substituting defaults.
- Preserve status semantics: `404` means "no such thing" (normal), `502` means "feed down" (triggers stale banner), and an upstream's status belongs in the response body via `respond.ts`.
- Use one authoritative upstream per fact (prefer the publisher over a secondary feed) and settle upstreams independently so one failure degrades honestly without blanking the record.
- Use CSS tokens (`var(--…)`) from `src/styles/tokens.css`, not hard-coded colors/sizes/durations; keep `--up`/`--down` for price direction and cyan for chrome.
- Disclose provenance and format displayed times in the reader's clock while keeping market computation in New York time (`intraday.ts`).
- Use `$derived` for computed values; reserve `$effect` only for syncing an outside system or kicking off idempotent, TTL-gated fetches.
- Never cache a failed read as absent; keep gated responses `Cache-Control: private` while billing is on so CDNs cannot leak entitled data.
- Enforce irreversible command and secret-read blocks via `.claude/settings.json` deny rules and `.gitignore` rather than prose alone.

## Where the detail lives

Per-module rationale lives in **docblocks next to the code** (start with `domain/theRead.ts` -> `domain/checks.ts`, `data/api.ts`, `state/resource.svelte.ts`).

| Topic | File |
| --- | --- |
| Architecture, why there is a server, and layering | [docs/architecture.md](docs/architecture.md) |
| Price store & stored datasets (chatter, GDELT, 5D, congress, screener, scrape) | [docs/data-stores.md](docs/data-stores.md) |
| Real-time prices, feed licensing, commercial risk & SSE design | [design/realtime-prices.md](design/realtime-prices.md) |
| Accounts & Meridian Plus billing | [docs/accounts-and-billing.md](docs/accounts-and-billing.md) |
| Posting to X & recurring UI patterns | [docs/posting-and-ui.md](docs/posting-and-ui.md) |
| Deliberate gaps & design choices | [docs/deliberate-gaps.md](docs/deliberate-gaps.md) |
| Wire contract, every shape and why | `src/lib/data/api.ts` |
| Design intent, brand, motion, state stances | `design/README.md` |
| Hosting: one Compute Engine VM, and why not Cloud Run | `deploy/README.md` |
| The three live drivers and what each catches | `scripts/README.md` |
| Running it, and what it costs | `SETUP.md` |

## Commits and PRs

- Do not add `Co-Authored-By` trailers, session links, or any other Claude attribution to commit messages or pull request descriptions (also configured in `.claude/settings.json`).
- A session running as Team Lead (`/team-lead`) re-reads `.claude/skills/team-lead/SKILL.md` after any context summary and builds every brief from `brief-template.md` beside it.
