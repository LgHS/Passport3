<script lang="ts">
	import { enhance } from '$app/forms';
	import { BIEN_PROPRIETE_LABEL, BIEN_TYPE_LABEL } from '$lib/amortissement';

	// One form to add an asset to the register and to correct one. `values` uses the field names, so
	// a failed submission's echo slots straight back in.
	let {
		action,
		values = {},
		factures,
		submitLabel,
		workingLabel,
		oncancel
	}: {
		action: string;
		values?: Record<string, string>;
		// Received invoices it may have been bought with.
		factures: { id: number; label: string }[];
		submitLabel: string;
		workingLabel: string;
		oncancel?: () => void;
	} = $props();

	let submitting = $state(false);
	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const helpClass = 'mt-1 text-xs text-gray-500';
	const str = (key: string) => values[key] ?? '';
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
		<div class="md:col-span-2">
			<label class={labelClass} for="bien-nom">Nom</label>
			<input id="bien-nom" name="nom" type="text" required value={str('nom')} placeholder="Imprimante 3D Prusa MK4" class={inputClass} />
		</div>
		<div>
			<label class={labelClass} for="bien-type">Type</label>
			<select id="bien-type" name="type" class={inputClass}>
				{#each Object.entries(BIEN_TYPE_LABEL) as [code, label] (code)}
					<option value={code} selected={str('type') === code}>{label}</option>
				{/each}
			</select>
		</div>
		<div>
			<label class={labelClass} for="bien-propriete">Appartient</label>
			<select id="bien-propriete" name="propriete" class={inputClass}>
				{#each Object.entries(BIEN_PROPRIETE_LABEL) as [code, label] (code)}
					<option value={code} selected={(str('propriete') || 'propre') === code}>{label}</option>
				{/each}
			</select>
		</div>
		<div>
			<label class={labelClass} for="bien-date">Date d'acquisition</label>
			<input id="bien-date" name="dateAcquisition" type="date" required value={str('dateAcquisition')} class={inputClass} />
			<p class={helpClass}>L'amortissement commence ce jour-là.</p>
		</div>
		<div>
			<label class={labelClass} for="bien-valeur">Valeur d'acquisition (€)</label>
			<input id="bien-valeur" name="valeurAcquisition" type="text" inputmode="decimal" required value={str('valeurAcquisition')} placeholder="0,00" class={inputClass} />
		</div>
		<div>
			<label class={labelClass} for="bien-duree">Durée d'amortissement (années)</label>
			<input id="bien-duree" name="dureeAnnees" type="number" min="1" max="50" required value={str('dureeAnnees') || '5'} class={inputClass} />
			<p class={helpClass}>Par exemple 3 ans pour du matériel informatique, 5 pour une machine, 10 pour du mobilier.</p>
		</div>
		<div>
			<label class={labelClass} for="bien-facture">Facture d'achat <span class="text-xs font-normal normal-case">(optionnel)</span></label>
			<select id="bien-facture" name="factureId" class={inputClass}>
				<option value="">—</option>
				{#each factures as f (f.id)}
					<option value={f.id} selected={str('factureId') === String(f.id)}>{f.label}</option>
				{/each}
			</select>
		</div>
		<div class="md:col-span-2">
			<label class={labelClass} for="bien-note">Note <span class="text-xs font-normal normal-case">(optionnel)</span></label>
			<textarea id="bien-note" name="note" rows="2" class={inputClass}>{str('note')}</textarea>
		</div>
	</div>
	<div class="mt-4 flex flex-wrap items-center gap-4">
		<button type="submit" disabled={submitting} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">{submitting ? workingLabel : submitLabel}</button>
		{#if oncancel}<button type="button" onclick={oncancel} class="text-sm underline">Annuler</button>{/if}
	</div>
</form>
