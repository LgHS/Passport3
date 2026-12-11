<script lang="ts">
	import { enhance } from '$app/forms';
	import TiersPicker from './TiersPicker.svelte';
	import type { TiersChoix } from '$lib/tiersRecherche';

	// One form for creating an invoice and editing a draft. Lines are repeated fields
	// (ligne_libelle / ligne_quantite / ligne_prix) the server reads with getAll(); a blank trailing
	// row is always offered and ignored server-side. `values` uses the field names so a failed
	// submission's echo slots straight back in.
	interface LigneValue {
		libelle: string;
		quantite: string;
		prix: string;
	}
	let {
		action,
		tiers,
		values = {},
		lignes: initialLignes = [],
		sensLocked = null,
		submitLabel = 'Enregistrer',
		workingLabel = 'Enregistrement…'
	}: {
		action: string;
		tiers: (TiersChoix & { estClient: boolean; estFournisseur: boolean })[];
		values?: Record<string, string | null | undefined>;
		lignes?: LigneValue[];
		// Set when editing: the direction can't change once the invoice exists.
		sensLocked?: 'emise' | 'recue' | null;
		submitLabel?: string;
		// The button's text while the form is being sent (« Créer » → « Création… »).
		workingLabel?: string;
	} = $props();

	let submitting = $state(false);
	// svelte-ignore state_referenced_locally
	let sens = $state<'emise' | 'recue'>(sensLocked ?? (values.sens === 'recue' ? 'recue' : 'emise'));
	// svelte-ignore state_referenced_locally
	let lignes = $state<LigneValue[]>(initialLignes.length > 0 ? [...initialLignes] : [{ libelle: '', quantite: '1', prix: '' }]);
	// svelte-ignore state_referenced_locally
	let cotisationType = $state(values.cotisationType ?? '');
	// Name of the chosen PDF, shown in the file field.
	let pdfNom = $state<string | null>(null);

	function str(key: string): string {
		return values[key] ?? '';
	}
	function addLigne() {
		lignes.push({ libelle: '', quantite: '1', prix: '' });
	}
	function removeLigne(i: number) {
		lignes.splice(i, 1);
		if (lignes.length === 0) addLigne();
	}
	function toNumber(v: string): number {
		const n = Number.parseFloat(v.replace(',', '.'));
		return Number.isFinite(n) ? n : 0;
	}
	const total = $derived(lignes.reduce((acc, l) => acc + Math.round(toNumber(l.quantite) * toNumber(l.prix) * 100), 0) / 100);
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });

	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const helpClass = 'mt-1 text-xs text-gray-500';

	// The tiers ticked « Client » or « Fournisseur » on their record, depending on the invoice's
	// direction; plus the one already chosen, so editing an invoice never loses its tiers.
	const tiersDuSens = $derived(
		tiers.filter((t) => (sens === 'recue' ? t.estFournisseur : t.estClient) || String(t.id) === str('tiersId'))
	);
	// Description, quantity, unit price, remove — the desktop columns; on mobile each line is a card.
	const ligneGrid = 'sm:grid-cols-[minmax(0,1fr)_6rem_8rem_5rem]';
</script>

{#snippet optionnel()}
	<span class="text-xs font-normal normal-case">(optionnel)</span>
{/snippet}

<form
	method="POST"
	{action}
	enctype="multipart/form-data"
	class="border border-black p-4"
	use:enhance={() => {
		submitting = true;
		return async ({ update }) => {
			await update({ reset: false });
			submitting = false;
		};
	}}
>
	{#if sensLocked}
		<input type="hidden" name="sens" value={sensLocked} />
	{:else}
		<fieldset class="mb-4 flex flex-wrap gap-4">
			<legend class={labelClass}>Sens</legend>
			<label class="flex items-center gap-2 text-sm"><input type="radio" name="sens" value="emise" bind:group={sens} /> Facture émise</label>
			<label class="flex items-center gap-2 text-sm"><input type="radio" name="sens" value="recue" bind:group={sens} /> Facture reçue (fournisseur)</label>
		</fieldset>
	{/if}

	<div class="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
		<div class="md:col-span-2">
			<label class={labelClass} for="tiersId">{sens === 'recue' ? 'Fournisseur' : 'Client'}</label>
			<TiersPicker
				id="tiersId"
				name="tiersId"
				tiers={tiersDuSens}
				value={str('tiersId')}
				vide={sens === 'recue'
					? 'Aucun fournisseur ne correspond. Coche « Fournisseur » sur la fiche du tiers, ou crée-le dans Tiers.'
					: 'Aucun client ne correspond. Coche « Client » sur la fiche du tiers, ou crée-le dans Tiers.'}
			/>
		</div>
		{#if sens === 'recue'}
			<div>
				<label class={labelClass} for="numero">Numéro de la facture du fournisseur</label>
				<input id="numero" name="numero" type="text" required value={str('numero')} class={inputClass} />
			</div>
		{/if}
		<div>
			{#if sens === 'recue'}
				<label class={labelClass} for="dateEmission">Date de la facture</label>
			{:else}
				<label class={labelClass} for="dateEmission">Date d’émission {@render optionnel()}</label>
			{/if}
			<input id="dateEmission" name="dateEmission" type="date" required={sens === 'recue'} value={str('dateEmission')} class={inputClass} />
			{#if sens === 'emise'}<p class={helpClass}>Vide : le jour où la facture est validée.</p>{/if}
		</div>
		<div>
			<label class={labelClass} for="dateEcheance">Échéance {@render optionnel()}</label>
			<input id="dateEcheance" name="dateEcheance" type="date" value={str('dateEcheance')} class={inputClass} />
			<p class={helpClass}>Vide : le délai de paiement des paramètres de la compta.</p>
		</div>
	</div>

	<h3 class="mb-4 text-sm font-bold uppercase">Lignes</h3>
	<!-- Column titles from sm; below, each line is a card whose fields carry their own labels. -->
	<div class="mb-1 hidden gap-2 text-sm font-bold uppercase sm:grid {ligneGrid}" aria-hidden="true">
		<span>Description</span>
		<span class="text-right">Quantité</span>
		<span class="text-right">Prix unitaire (€)</span>
		<span></span>
	</div>
	<div class="space-y-2">
		{#each lignes as ligne, i (i)}
			<div class="grid grid-cols-2 gap-4 border border-black p-3 sm:items-center sm:gap-2 sm:border-0 sm:p-0 {ligneGrid}">
				<div class="col-span-2 sm:col-span-1">
					<label class="{labelClass} sm:sr-only" for="ligne-{i}-libelle">Description</label>
					<input id="ligne-{i}-libelle" type="text" name="ligne_libelle" bind:value={ligne.libelle} class={inputClass} />
				</div>
				<div>
					<label class="{labelClass} sm:sr-only" for="ligne-{i}-quantite">Quantité</label>
					<input id="ligne-{i}-quantite" type="text" name="ligne_quantite" inputmode="decimal" bind:value={ligne.quantite} class="{inputClass} text-right" />
				</div>
				<div>
					<label class="{labelClass} sm:sr-only" for="ligne-{i}-prix">Prix unitaire (€)</label>
					<input id="ligne-{i}-prix" type="text" name="ligne_prix" inputmode="decimal" placeholder="0,00" bind:value={ligne.prix} class="{inputClass} text-right" />
				</div>
				<div class="col-span-2 sm:col-span-1 sm:text-right">
					<button type="button" onclick={() => removeLigne(i)} aria-label="Retirer la ligne {i + 1}" class="text-xs font-bold text-red-700 uppercase underline">Retirer</button>
				</div>
			</div>
		{/each}
	</div>
	<div class="mt-4 mb-6 flex flex-wrap items-center justify-between gap-4">
		<button type="button" onclick={addLigne} class="text-xs font-bold uppercase underline">Ajouter une ligne</button>
		<p class="text-sm font-bold">Total : {amountFormat.format(total)}</p>
	</div>

	{#if sens === 'emise'}
		<h3 class="mb-4 text-sm font-bold uppercase">Cotisation ouverte par cette facture</h3>
		<div class="mb-4 grid grid-cols-1 gap-4 md:grid-cols-2">
			<div>
				<label class={labelClass} for="cotisationType">Type</label>
				<select id="cotisationType" name="cotisationType" bind:value={cotisationType} class={inputClass}>
					<option value="">Aucune</option>
					<option value="facturee">Cotisation (société adhérente)</option>
					<option value="sponsoring">Sponsoring</option>
				</select>
			</div>
			{#if cotisationType}
				<div>
					<label class={labelClass} for="cotisationSieges">Sièges</label>
					<input id="cotisationSieges" name="cotisationSieges" type="number" min="0" value={str('cotisationSieges') || '1'} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="cotisationDebut">Du</label>
					<input id="cotisationDebut" name="cotisationDebut" type="date" required value={str('cotisationDebut')} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="cotisationFin">Au</label>
					<input id="cotisationFin" name="cotisationFin" type="date" required value={str('cotisationFin')} class={inputClass} />
					<p class={helpClass}>Le dernier jour couvert.</p>
				</div>
			{/if}
		</div>
	{:else}
		<div class="mb-4">
			<label class={labelClass} for="pdf">Document de la facture {@render optionnel()}</label>
			<!-- The native input lies invisible over its box, like the photos of /incidents: the box
			     shows the chosen file, and the input stays focusable for the keyboard. -->
			<label
				for="pdf"
				class="relative flex min-h-12 cursor-pointer items-center justify-center border border-dashed border-black px-3 py-3 text-center text-sm break-all hover:bg-gray-100 focus-within:bg-gray-100"
			>
				{pdfNom ?? '+ Choisir un PDF ou une photo (JPEG, PNG)'}
				<input
					id="pdf"
					name="pdf"
					type="file"
					accept="application/pdf,image/jpeg,image/png"
					class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
					onchange={(e) => (pdfNom = e.currentTarget.files?.[0]?.name ?? null)}
				/>
			</label>
			<p class={helpClass}>Une photo est enregistrée en PDF, sur une page A4.</p>
		</div>
	{/if}

	<div class="mb-4">
		<label class={labelClass} for="note">Note {@render optionnel()}</label>
		<textarea id="note" name="note" rows="2" class={inputClass}>{str('note')}</textarea>
		{#if sens === 'emise'}<p class={helpClass}>Imprimée en bas de la facture.</p>{/if}
	</div>

	<button type="submit" disabled={submitting} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
		{submitting ? workingLabel : submitLabel}
	</button>
</form>
