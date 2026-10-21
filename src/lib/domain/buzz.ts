/**
 * Stocktwits messages bucketed by hour — the buzz series behind the Crowd
 * group's histogram.
 *
 * Pure, so the server's read and its tests share it: `sources/stocktwits.ts`
 * hands over the timestamps it collected and the moment it collected them.
 *
 * ## The series runs to the hour it was read, not to the newest message
 *
 * The stream is newest first, and the sample is complete over its own span:
 * every message from the oldest one collected up to the moment of the read is
 * in it. So an hour after the newest message is as real a zero as a quiet hour
 * between two messages. Ending the series at the newest message instead drew
 * the hour a thin name was last mentioned, weeks ago, under a label saying
 * "now" — and set it against the hours before it as "latest hour +2500%".
 *
 * The series still never reaches back past the oldest message collected,
 * because an hour before the sample is one nobody looked at.
 */

const HOUR_MS = 60 * 60_000;

export interface Buzz {
	/** Message counts per hour, oldest first, ending at the hour of the read. */
	buzz: { date: string; count: number }[];
	/** The latest hour against the mean of the hours before it, in percent. */
	buzzDelta?: number;
	/** Hours from the oldest message collected to the read. */
	spanHours?: number;
}

/**
 * @param stamps  when each collected message was posted, in epoch ms, any order
 * @param now     when the stream was read
 * @param buckets how many trailing hours to return
 */
export function hourlyBuzz(stamps: readonly number[], now: number, buckets: number): Buzz {
	if (!stamps.length) return { buzz: [] };

	const sorted = [...stamps].sort((a, b) => a - b);
	const hour = (t: number) => Math.floor(t / HOUR_MS) * HOUR_MS;

	const counts = new Map<number, number>();
	for (const t of sorted) counts.set(hour(t), (counts.get(hour(t)) ?? 0) + 1);

	// A message stamped after the read is clock skew between us and the
	// platform, and is kept rather than dropped off the end.
	const end = Math.max(hour(now), hour(sorted[sorted.length - 1]));
	const start = Math.max(hour(sorted[0]), end - (buckets - 1) * HOUR_MS);

	// Every hour in the window rather than only the ones with messages: a quiet
	// hour inside a complete sample is a zero worth drawing, and skipping it
	// would compress the timeline.
	const buzz: Buzz['buzz'] = [];
	for (let t = start; t <= end; t += HOUR_MS) {
		buzz.push({ date: new Date(t).toISOString(), count: counts.get(t) ?? 0 });
	}

	// The latest hour is excluded from its own baseline, and with no messages
	// in the hours before it there is no rate to compare against.
	let buzzDelta: number | undefined;
	if (buzz.length >= 2) {
		const prior = buzz.slice(0, -1);
		const mean = prior.reduce((sum, b) => sum + b.count, 0) / prior.length;
		if (mean > 0) buzzDelta = ((buzz[buzz.length - 1].count - mean) / mean) * 100;
	}

	return { buzz, buzzDelta, spanHours: (Math.max(now, sorted[sorted.length - 1]) - sorted[0]) / HOUR_MS };
}
