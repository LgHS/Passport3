<script lang="ts">
	import { enhance } from '$app/forms';
	import TiersPicker from './TiersPicker.svelte';
	import type { TiersChoix } from '$lib/tiersRecherche';

	// One form to create a guarantee and to correct one: who it was given to, and for what.
	let {
		action,
		values = {},
		tiers,
		submitLabel,
		workingLabel,
		oncancel
	}: {
		action: string;
		values?: Record<string, string>;
		tiers: TiersChoix[];
		submitLabel: string;
		workingLabel: string;
		oncancel?: () => void;
	} = $props();

	let submitting = $state(false);
	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
</script>

<form
	method="POST"
	{action}
	class="border border-black p-4"
	use:enhance={() => {
		submitting = true;
		return async ({ update }) => {
			await update({ reset: false });
			submitting = false;
		};
	}}
>
	<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
		<div>
			<label class={labelClass} for="garantie-tiers">Bénéficiaire</label>
			<TiersPicker id="garantie-tiers" name="tiersId" {tiers} value={values.tiersId ?? ''} />
		</div>
		<div>
			<label class={labelClass} for="garantie-objet">Objet</label>
			<input id="garantie-objet" name="objet" type="text" required value={values.objet ?? ''} placeholder="Caution du local" class={inputClass} />
		</div>
		<div class="md:col-span-2">
			<label class={labelClass} for="garantie-note">Note <span class="text-xs font-normal normal-case">(optionnel)</span></label>
			<textarea id="garantie-note" name="note" rows="2" class={inputClass}>{values.note ?? ''}</textarea>
		</div>
	</div>
	<div class="mt-4 flex flex-wrap items-center gap-4">
		<button type="submit" disabled={submitting} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">{submitting ? workingLabel : submitLabel}</button>
		{#if oncancel}<button type="button" onclick={oncancel} class="text-sm underline">Annuler</button>{/if}
	</div>
</form>
