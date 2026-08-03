/**
 * The large-cap universe driving the market map and the screener:
 * [symbol, market cap in $B, today's move in %].
 *
 * Only 13 of these names have full data in `db.ts`. The rest get their
 * remaining metrics from a deterministic hash (see domain/symbolHash.ts) so
 * they never shuffle between renders — in production they'd come from the
 * market-data provider.
 */
export type UniverseEntry = readonly [symbol: string, cap: number, pct: number];

export const UNIVERSE: ReadonlyArray<readonly [sector: string, names: readonly UniverseEntry[]]> = [
	['Semiconductors', [['NVDA', 4200, 2.14], ['TSM', 980, 0.74], ['AVGO', 1120, 1.02], ['AMD', 320, -0.86], ['QCOM', 190, -0.32], ['MU', 165, 3.1], ['ARM', 140, 1.85], ['INTC', 105, -1.42]]],
	['Software', [['MSFT', 3600, 0.52], ['ORCL', 620, -0.44], ['PLTR', 375, -2.14], ['CRM', 280, 0.31], ['ADBE', 240, -1.12], ['NOW', 210, 0.88], ['INTU', 195, 0.24]]],
	['Internet', [['AMZN', 2540, 0.67], ['GOOGL', 2480, 1.12], ['META', 1870, -0.86], ['NFLX', 520, 1.44], ['UBER', 180, -0.55], ['ABNB', 85, 0.42]]],
	['Hardware', [['AAPL', 3450, -0.34], ['ANET', 145, 2.02], ['DELL', 78, 1.21], ['HPQ', 32, -0.18]]],
	['Financials', [['BRK.B', 1050, 0.34], ['JPM', 720, 0.58], ['V', 640, -0.12], ['MA', 510, 0.28], ['BAC', 340, 0.22], ['WFC', 250, -0.31], ['MS', 210, 0.46], ['GS', 175, 1.14], ['COIN', 95, 4.42]]],
	['Healthcare', [['LLY', 820, -1.05], ['UNH', 480, 0.62], ['JNJ', 400, 0.18], ['ABBV', 350, -0.44], ['MRK', 260, 0.92], ['TMO', 210, 0.35], ['PFE', 155, -0.68]]],
	['Consumer', [['TSLA', 1180, -1.87], ['WMT', 780, 0.44], ['COST', 420, 0.16], ['PG', 390, 0.08], ['HD', 380, -0.52], ['KO', 290, 0.22], ['MCD', 210, -0.36], ['NKE', 110, -1.24]]],
	['Energy', [['XOM', 508, 0.94], ['CVX', 300, 0.71], ['COP', 130, -0.22], ['SLB', 65, 1.35], ['OXY', 52, -0.94]]],
	['Industrials', [['GE', 280, 1.08], ['CAT', 190, 0.66], ['HON', 145, 0.12], ['BA', 140, -1.62], ['UNP', 135, -0.28], ['LMT', 105, 0.54]]]
];

export const SECTORS = UNIVERSE.map(([sector]) => sector);
