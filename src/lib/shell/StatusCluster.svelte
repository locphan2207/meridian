<script lang="ts">
	import Bell from 'phosphor-svelte/lib/Bell';

	// Fixed in the prototype — the whole feed is simulated, so there is no live
	// clock to read. Replace with real session state when a feed is wired in.
	const sessionLabel = 'Open · 15:41 ET';
</script>

<div class="cluster">
	<span class="session">
		<span class="dot"></span>
		{sessionLabel}
	</span>

	<!-- Required disclosure. Keep it until the data is real. -->
	<span class="simulated">SIMULATED DATA</span>

	<button class="icon-btn" aria-label="Notifications">
		<Bell size={15} />
	</button>

	<button class="avatar" aria-label="Account"></button>
</div>

<style>
	.cluster {
		display: flex;
		align-items: center;
		gap: 14px;
		font-size: 11.5px;
		color: var(--ink-label);
	}

	.session {
		display: flex;
		align-items: center;
		gap: 5px;
	}

	.dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--up);
		display: block;
	}

	.simulated {
		border: 1px solid var(--ink-border-soft);
		border-radius: var(--r-pill);
		padding: 1px 6px;
		letter-spacing: 0.08em;
	}

	.icon-btn {
		display: grid;
		place-items: center;
		color: var(--ink-label);
		transition: color var(--dur-hover) var(--ease);
	}

	.icon-btn:hover {
		color: var(--ink-body);
	}

	.avatar {
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: var(--hairline);
		display: block;
		flex: none;
	}

	/* Tight widths: drop the session clock and bell, but never the
	   SIMULATED DATA disclosure. */
	@media (max-width: 1279px) {
		.cluster {
			gap: 10px;
		}

		.session {
			display: none;
		}
	}

	@media (max-width: 767px) {
		.icon-btn {
			display: none;
		}

		.simulated {
			font-size: var(--text-micro);
			white-space: nowrap;
		}
	}
</style>
