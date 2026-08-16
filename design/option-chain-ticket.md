# Option-chain ticket — designed, not built

![The ticket, pricing a 172.5/185 call vertical](option-chain-ticket.png)

The only fully specified design in Meridian that was never implemented. It is
kept here because it is the one piece of the original bundle that could not be
recovered from the running app — everything else in that handoff either shipped
or was superseded, but this exists nowhere else.

## Why it wasn't built

The option chain panel **reads; it does not trade.** Quotes are text, not
controls: there is no leg selection, no ticket and no order path anywhere in the
product, and nothing prices a position. The `Trade` button in the quote header
was dropped for the same reason.

That was a deliberate scope decision, not an oversight or a backlog item that
slipped. There is no brokerage behind Meridian, and a control that looks like it
places an order but doesn't is worse than no control — it is the one kind of
dishonesty this product is built to avoid.

Everything *around* the ticket shipped as drawn: the mirrored grid, the context
strip, the spot rule, the OI bars and the greek toggle.

## The spec, if it is ever picked up

A 52px bar with a raised fill, sitting under the chain table.

**Building a position**

- Clicking an **ask** buys a leg; clicking a **bid** sells one.
- Maximum four legs.
- A chosen leg highlights in the grid — accent `0.28` for a buy, down-colour
  `0.22` for a sell — and appears in the bar as a removable chip.

**What the bar reports**, priced live from the legs:

| Figure | Notes |
| --- | --- |
| Net debit / credit | The position's cost or premium received |
| Max gain | |
| Max loss | |
| Breakeven | Exact for a single leg and for verticals |

Plus `Clear` and `Review order`.

**Combinations beyond a vertical show `—` rather than an approximation.** This is
the §1 rule of the design intent applied to a derived figure: a breakeven that is
merely plausible is indistinguishable on screen from one that is exact, and the
reader has no way to tell which they are looking at.

## What building it would require

Beyond the UI: a pricing module for multi-leg positions. Nothing in the current
domain layer prices a position — the option maths present today reduces a chain
(expected move, max pain, put/call, ATM IV) rather than valuing a combination.
That module is the real cost, and it belongs in the pure domain layer where it
can be unit tested against known payoffs.

Picking this up also means answering the question the design defers: what
`Review order` does when there is nothing to submit to.
