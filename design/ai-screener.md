# Screener AI search: not pursued

Status: **not pursued (owner, 5 November 2026).** Issue #125 asked for a
sentence box in the Screener. After several design rounds the owner decided
against building it: people can just talk to their AI outside this website,
and what the Screener actually lacked was reach, not a parser. The work that
replaces it is [`screener-whole-market.md`](screener-whole-market.md): every
US listing, searched on the server, with filters on any column and no model.

The full design, with its measurements, sources and the owner's decisions as
they stood, is in [PR #139](https://github.com/locphan2207/meridian/pull/139)
(branch `design/ai-screener-gcp`). The earlier system-level version is in this
file's history, and its code-level companion is
[`ai-screener-implementation.md`](ai-screener-implementation.md), kept as
written.

Findings worth keeping if this is ever reopened:

- **Cost per search.** Gemini 3.5 Flash-Lite on Vertex AI (`us`) was about
  **$0.002 a sentence** (~3,000 tokens in, ~400 out), so ~$45 a month at
  1,000 searches a day and ~$44,750 at a million, nearly all model
  (estimates, 4 November 2026). A parse cache saved about 30%.
- **Themes need Google Search, and its terms constrain them.** A clause no
  column holds ("AI data-center suppliers") can only be answered by grounding
  with Google Search, whose terms forbid modifying, re-ranking, filtering or
  caching its answer. So a theme can only be shown as Google's own panel
  beside the table, never merged into it, and every shared link reruns it.
  That also made themes the first feature needing an account.
- **The 250-name limit is what led here.** Measuring for the AI design found
  the Screener's 250 names start at about $70.5B, so a sentence like "over
  $20B" matched everything. Searching the whole market needs no model at all,
  and became the design that is going ahead.
- **Yield is absent for NYSE listings** in Nasdaq's per-company read, and the
  roster's prices are a session late; both carry over to the new design.
