import type { Leg, OptionType, Side } from '$lib/domain/options';

const MAX_LEGS = 4;

/**
 * The option ticket. Clicking an ask buys a leg, a bid sells one; clicking the
 * same cell again removes it. Past four legs the oldest drops off.
 */
class TicketState {
	legs = $state<Leg[]>([]);

	has(t: OptionType, side: Side, K: number): boolean {
		return this.legs.some((l) => l.t === t && l.side === side && l.K === K);
	}

	toggle(t: OptionType, side: Side, K: number, price: number): void {
		const i = this.legs.findIndex((l) => l.t === t && l.side === side && l.K === K);
		if (i >= 0) {
			this.legs.splice(i, 1);
			return;
		}
		this.legs.push({ t, side, K, price });
		if (this.legs.length > MAX_LEGS) this.legs = this.legs.slice(-MAX_LEGS);
	}

	remove(leg: Leg): void {
		this.legs = this.legs.filter((l) => !(l.t === leg.t && l.side === leg.side && l.K === leg.K));
	}

	clear(): void {
		this.legs = [];
	}
}

export const ticket = new TicketState();
