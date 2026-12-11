<script lang="ts">
	import { showToast } from '$lib/stores/toast.svelte';
	import BienForm from '$lib/components/compta/BienForm.svelte';
	import { BIEN_TYPE_LABEL } from '$lib/amortissement';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// svelte-ignore state_referenced_locally
	let creating = $state(!!form?.error || !!data.prerempli);

	$effect(() => {
		if (form?.error) showToast('error', form.error);
	});

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const date = $derived(new Date(`${data.dateIso}T00:00:00Z`));
	const cell = 'border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white';
	const cellLink = 'no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white';

	function etat(b: PageData['biens'][number]): string {
		if (b.valeur === null) return `Acquis le ${dateFormat.format(b.dateAcquisition)}`;
		if (b.dateSortie && b.dateSortie.getTime() <= date.getTime()) return `Sorti le ${dateFormat.format(b.dateSortie)}`;
		if (b.valeur === 0) return 'Amorti';
		return 'En service';
	}

	const totalPropre = $derived(Math.round((data.totaux.machines_propres + data.totaux.mobilier_propres) * 100) / 100);
	const totalAutre = $derived(Math.round((data.totaux.machines_autres + data.totaux.mobilier_autres) * 100) / 100);
</script>

<svelte:head>
	<title>Biens — Compta — Passport</title>
</svelte:head>

<section>
	<div class="mb-2 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">Biens</h1>
		{#if !creating}
			<button type="button" onclick={() => (creating = true)} class="btn-primary px-4 py-2 text-sm">Ajouter un bien</button>
		{/if}
	</div>
	<p class="mb-6 text-sm text-gray-600">
		Machines, mobilier et matériel roulant, amortis chaque jour sur leur durée. Leur valeur au 31 décembre va seule dans
		l'état du patrimoine des comptes annuels.
	</p>

	{#if creating}
		<div class="mb-6">
			<BienForm
				action="?/create"
				values={form?.values ?? data.prerempli ?? {}}
				factures={data.factures}
				submitLabel="Ajouter"
				workingLabel="Ajout…"
				oncancel={() => (creating = false)}
			/>
		</div>
	{/if}

	<form method="GET" class="mb-6 flex flex-wrap items-end gap-4">
		<div>
			<label class="mb-1 block text-sm font-bold uppercase" for="date">Valeur au</label>
			<input id="date" name="date" type="date" value={data.dateIso} class="border border-black px-3 py-2 text-sm" />
		</div>
		<button type="submit" class="btn-primary px-4 py-2 text-sm">Afficher</button>
	</form>

	<div class="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
		<div class="border border-black p-4 text-sm">
			<h2 class="mb-2 text-sm font-bold uppercase">En pleine propriété</h2>
			<dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
				<dt>{BIEN_TYPE_LABEL.machines}</dt><dd class="text-right">{amountFormat.format(data.totaux.machines_propres)}</dd>
				<dt>{BIEN_TYPE_LABEL.mobilier}</dt><dd class="text-right">{amountFormat.format(data.totaux.mobilier_propres)}</dd>
				<dt class="font-bold">Total</dt><dd class="text-right font-bold">{amountFormat.format(totalPropre)}</dd>
			</dl>
		</div>
		<div class="border border-black p-4 text-sm">
			<h2 class="mb-2 text-sm font-bold uppercase">Autres (leasing, mis à disposition…)</h2>
			<dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
				<dt>{BIEN_TYPE_LABEL.machines}</dt><dd class="text-right">{amountFormat.format(data.totaux.machines_autres)}</dd>
				<dt>{BIEN_TYPE_LABEL.mobilier}</dt><dd class="text-right">{amountFormat.format(data.totaux.mobilier_autres)}</dd>
				<dt class="font-bold">Total</dt><dd class="text-right font-bold">{amountFormat.format(totalAutre)}</dd>
			</dl>
		</div>
	</div>

	{#if data.biens.length === 0}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
			Aucun bien dans le registre. Ajoute-en un, ou ouvre une facture reçue et choisis « Enregistrer comme bien » sur sa ligne.
		</p>
	{:else}
		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="space-y-2 sm:hidden">
			{#each data.biens as b (b.id)}
				<a href="/compta/biens/{b.id}" class="no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white">
					<p class="font-bold">{b.nom}</p>
					<p class="mt-1 opacity-70">{BIEN_TYPE_LABEL[b.type]}{b.propriete === 'autre' ? ' · autre' : ''}</p>
					<p class="mt-1">{amountFormat.format(b.valeurAcquisition)} le {dateFormat.format(b.dateAcquisition)}, sur {b.dureeAnnees} an{b.dureeAnnees > 1 ? 's' : ''}</p>
					<p class="mt-1 font-bold">Valeur : {b.valeur === null ? '—' : amountFormat.format(b.valeur)}</p>
					<p class="mt-1 text-xs font-bold uppercase">{etat(b)}</p>
				</a>
			{/each}
		</div>

		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Bien</th>
						<th class="border border-black px-3 py-2 text-left">Acquis le</th>
						<th class="border border-black px-3 py-2 text-right">Valeur d'achat</th>
						<th class="border border-black px-3 py-2 text-right">Durée</th>
						<th class="border border-black px-3 py-2 text-right">Valeur au {dateFormat.format(date)}</th>
						<th class="border border-black px-3 py-2 text-left">État</th>
					</tr>
				</thead>
				<tbody>
					{#each data.biens as b (b.id)}
						{@const href = `/compta/biens/${b.id}`}
						<tr class="group">
							<td class={cell}>
								<a {href} class={cellLink}>
									{b.nom}
									<span class="block text-xs opacity-70">{BIEN_TYPE_LABEL[b.type]}{b.propriete === 'autre' ? ' · autre' : ''}</span>
								</a>
							</td>
							<td class={cell}><a {href} class={cellLink}>{dateFormat.format(b.dateAcquisition)}</a></td>
							<td class={cell}><a {href} class="{cellLink} text-right">{amountFormat.format(b.valeurAcquisition)}</a></td>
							<td class={cell}><a {href} class="{cellLink} text-right">{b.dureeAnnees} an{b.dureeAnnees > 1 ? 's' : ''}</a></td>
							<td class={cell}><a {href} class="{cellLink} text-right font-bold">{b.valeur === null ? '—' : amountFormat.format(b.valeur)}</a></td>
							<td class={cell}><a {href} class={cellLink}>{etat(b)}</a></td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>
