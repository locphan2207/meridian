# Meter chop — loading motion for the main meter

Exploration, October 2026. While Signal Read's checks are being read, the
eleven bars of the band's meter (`ConvictionMeter.svelte`) now rise and fall in
height, each on its own periods, like rough water. The watchlist rail's mini
meter (`RowMeter.svelte`) keeps today's blink and is not touched.

Each recording is the real app at `/terminal/AAPL` with every `/api/*` read
held, so the band stays pending: 8 seconds, 1440 wide, cropped to the band and
enlarged 3×. In dev, `?chop=a|b|c|d` on the terminal URL picks a version.

| File | Version |
| --- | --- |
| `version-a.webm` | **A, swell.** One slow, low rise and fall per bar, neighbours a fixed beat apart, so a calm surface rolls across the row. Height only, no blink. Peaks around 2.3×. |
| `version-b.webm` | **B, chop.** Two quick waves per bar on unrelated periods, every bar on its own, up to the full 4×, with today's blink still on top. The most restless. |
| `version-c.webm` | **C, whitecaps.** Bars sit almost flat with a faint ripple, and now and then one spikes up sharply, lightens at the crest and drops back. Rare crests, not a rolling surface. |
| `version-d.webm` | **D, rough surface.** One swell passes under the whole row while each bar's own chop rides on it, so neighbours move together, loosely. Height only, no blink. |
| `version-b-390.webm` | B at 390 wide, where the peak is capped at 2× so the bars stay clear of the sentence above. |

What all four share:

- Height is a `transform` from the bar's bottom edge only. The 6px box never
  changes, the band does not change height, and nothing shifts.
- The peak is the arrival swell's own: 4× from 768, 2× below. Each bar's two
  layers multiply, and their amplitudes are exponents of the peak that sum to
  at most 1, so no moment crosses it.
- Fixed tables, not randomness: the blink's periods and offsets, plus a
  second, non-harmonic period table and an amplitude table
  (`--dur-chop-*`, `--amp-chop-*` in `tokens.css`). The same bar moves the
  same way on every load.
- Greys at or below today's blink, so nothing reads as a verdict.
- When the read lands the fill-and-swell wave runs exactly as before.
- Under `prefers-reduced-motion: reduce` the bars are flat and still.
