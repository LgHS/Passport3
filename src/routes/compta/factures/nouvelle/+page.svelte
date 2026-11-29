<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import FactureForm from '$lib/components/compta/FactureForm.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	$effect(() => {
		if (form?.error) showToast('error', form.error);
	});

	const values = $derived(form?.values ?? (data.preselectedTiersId ? { tiersId: data.preselectedTiersId } : {}));
</script>

<svelte:head>
	<title>Nouvelle facture — Compta — Passport</title>
</svelte:head>

<section>
	<div class="mb-2 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">Nouvelle facture</h1>
		<a href="/compta/factures" class="text-sm">← Factures</a>
	</div>
	<p class="mb-6 text-sm text-gray-600">
		Une facture émise est créée en brouillon : elle reçoit son numéro et son PDF à la validation, depuis sa
		fiche. Une facture reçue est enregistrée telle quelle, avec le numéro du fournisseur.
	</p>
	<FactureForm action="?/create" tiers={data.tiers} {values} lignes={form?.lignes ?? []} submitLabel="Créer" />

	<h2 class="mt-6 mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Facture reçue depuis un fichier UBL</h2>
	<form method="POST" action="?/importerUbl" enctype="multipart/form-data" class="border border-black p-4" use:enhance>
		<p class="mb-3 text-sm text-gray-600">
			Le fichier XML (Peppol / UBL) transmis par le fournisseur : le fournisseur est retrouvé par son numéro
			d'entreprise ou créé, la facture est enregistrée avec ses lignes, le fichier et le PDF éventuellement
			joint sont conservés.
		</p>
		<label class="mb-1 block text-sm font-bold uppercase" for="ubl">Fichier UBL</label>
		<input id="ubl" name="ubl" type="file" accept=".xml,application/xml,text/xml" required class="text-sm" />
		<button type="submit" class="btn-primary mt-3 block px-4 py-2 text-sm disabled:opacity-50">Importer</button>
	</form>
</section>
