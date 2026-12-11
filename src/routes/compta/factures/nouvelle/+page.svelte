<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import FactureForm from '$lib/components/compta/FactureForm.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	$effect(() => {
		if (form?.error) showToast('error', form.error);
	});

	const values = $derived(form && 'values' in form ? form.values : data.preselectedTiersId ? { tiersId: data.preselectedTiersId } : {});
	const lignes = $derived(form && 'lignes' in form ? form.lignes : []);

	// Émise or reçue, as chosen in the form: the UBL import is only for a received invoice.
	// svelte-ignore state_referenced_locally
	let sens = $state<'emise' | 'recue'>(values?.sens === 'recue' ? 'recue' : 'emise');

	let importing = $state(false);
	// Name of the chosen UBL file, shown in the file field.
	let ublNom = $state<string | null>(null);
</script>

<svelte:head>
	<title>Nouvelle facture — Compta — Passport</title>
</svelte:head>

<section>
	<a href="/compta/factures" class="mb-4 inline-block text-sm">← Retour aux factures</a>
	<h1 class="mb-2 bg-black px-4 py-3 text-base font-bold text-white uppercase">Nouvelle facture</h1>
	<p class="mb-6 text-sm text-gray-600">
		Une facture émise est créée en brouillon : elle reçoit son numéro et son PDF à la validation, depuis sa
		fiche. Une facture reçue est enregistrée telle quelle, avec le numéro du fournisseur.
	</p>
	<div class="mb-6">
		<FactureForm action="?/create" tiers={data.tiers} {values} {lignes} bind:sens submitLabel="Créer" workingLabel="Création…" />
	</div>

	{#if sens === 'recue'}
		<h2 class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Facture reçue depuis un fichier UBL</h2>
		<form
			method="POST"
			action="?/importerUbl"
			enctype="multipart/form-data"
			class="border border-black p-4"
			use:enhance={() => {
				importing = true;
				return async ({ update }) => {
					await update({ reset: true });
					importing = false;
					ublNom = null;
				};
			}}
		>
			<p class="mb-4 text-sm text-gray-600">
				Le fichier XML (Peppol / UBL) transmis par le fournisseur : le fournisseur est retrouvé par son numéro
				d'entreprise ou créé, la facture est enregistrée avec ses lignes, le fichier et le PDF éventuellement
				joint sont conservés.
			</p>
			<div class="mb-4">
				<label class="mb-1 block text-sm font-bold uppercase" for="ubl">Fichier UBL</label>
				<!-- The native input lies invisible over its box, like the photos of /incidents: the box
				     shows the chosen file, and the input stays focusable for the keyboard. -->
				<label
					for="ubl"
					class="relative flex min-h-12 cursor-pointer items-center justify-center border border-dashed border-black px-3 py-3 text-center text-sm break-all hover:bg-gray-100 focus-within:bg-gray-100"
				>
					{ublNom ?? '+ Choisir un fichier XML'}
					<input
						id="ubl"
						name="ubl"
						type="file"
						accept=".xml,application/xml,text/xml"
						required
						class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
						onchange={(e) => (ublNom = e.currentTarget.files?.[0]?.name ?? null)}
					/>
				</label>
			</div>
			<button type="submit" disabled={importing} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
				{importing ? 'Import en cours…' : 'Importer'}
			</button>
		</form>
	{/if}
</section>
