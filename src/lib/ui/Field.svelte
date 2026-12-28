<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';

	interface Props {
		label: string;
		type?: 'text' | 'email' | 'password';
		placeholder?: string;
		/** Two-way bound by the caller with bind:value. */
		value: string;
		autocomplete?: HTMLInputAttributes['autocomplete'];
		/** Optional control on the label row. */
		action?: Snippet;
		/** Optional inline control inside the right edge of the input, e.g. Show/Hide. */
		suffix?: Snippet;
		hint?: Snippet;
	}

	let {
		label,
		type = 'text',
		placeholder = '',
		value = $bindable(),
		autocomplete,
		action,
		suffix,
		hint
	}: Props = $props();

	const id = $props.id();
</script>

<div class="field">
	<div class="label-row">
		<label for={id}>{label}</label>
		{#if action}
			{@render action()}
		{/if}
	</div>

	<!--
		`type` can't be a dynamic attribute on an input that also uses
		bind:value — Svelte needs to know which binding to generate. The two
		fixed branches are the standard way around it.
	-->
	<div class="control" class:has-suffix={!!suffix}>
		{#if type === 'password'}
			<input {id} type="password" {placeholder} {autocomplete} bind:value />
		{:else if type === 'email'}
			<input {id} type="email" {placeholder} {autocomplete} bind:value />
		{:else}
			<input {id} type="text" {placeholder} {autocomplete} bind:value />
		{/if}
		{#if suffix}
			<div class="suffix">
				{@render suffix()}
			</div>
		{/if}
	</div>

	{#if hint}
		<span class="hint">{@render hint()}</span>
	{/if}
</div>

<style>
	.field {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.label-row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}

	label {
		font-size: var(--text-row);
		font-weight: 500;
		color: var(--ink-body);
	}

	.control {
		position: relative;
		display: flex;
		align-items: center;
	}

	/*
	 * 48px and 16px type (#207): a press the size of a thumb, and type at the
	 * size below which iOS Safari zooms the page into a focused field.
	 */
	input {
		height: 48px;
		padding: 0 14px;
		background: var(--raised);
		border: 1px solid var(--ink-line);
		border-radius: var(--r-tile);
		font-size: var(--text-input);
		width: 100%;
		transition: border-color var(--dur-hover) var(--ease);
	}

	.control.has-suffix input {
		padding-right: 76px;
	}

	.suffix {
		position: absolute;
		right: 4px;
		top: 50%;
		transform: translateY(-50%);
		display: flex;
		align-items: center;
	}

	input::placeholder {
		color: var(--ink-label);
	}

	input:focus {
		border-color: var(--accent);
	}

	.hint {
		font-size: var(--text-small);
		color: var(--ink-label);
	}
</style>
