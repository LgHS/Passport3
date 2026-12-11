<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { showToast } from '$lib/stores/toast.svelte';
	import BienForm from '$lib/components/compta/BienForm.svelte';
	import { BIEN_PROPRIETE_LABEL, BIEN_TYPE_LABEL, finAmortissement } from '$lib/amortissement';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	const b = $derived(data.bien);

	// svelte-ignore state_referenced_locally
	let editing = $state(!!form?.values);
	let pending = $state<Record<string, boolean>>({});

	$effect(() => {
		if (form?.success) {
			showToast('success', form.success);
			editing = false;
		} else if (form?.error) showToast('error', form.error);
	});

	function envoi(nom: string, confirmation: string | null = null): SubmitFunction {
		return ({ cancel }) => {
			if (confirmation && !confirm(confirmation)) {
				cancel();
				return;
			}
			pending[nom] = true;
			return async ({ update }) => {
				await update({ reset: false });
				pending[nom] = false;
			};
		};
	}

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'long', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const h2 = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
</script>

<svelte:head>
	<title>{b.nom} — Biens — Compta — Passport</title>
</svelte:head>

<section>
	<a href="/compta/biens" class="mb-4 inline-block text-sm">← Retour aux biens</a>
	<h1 class="mb-6 bg-black px-4 py-3 text-base font-bold break-words text-white uppercase">{b.nom}</h1>

	{#if editing}
		<div class="mb-6">
			<BienForm
				action="?/update"
				values={form?.values ?? data.values}
				factures={data.factures}
				submitLabel="Enregistrer"
				workingLabel="Enregistrement…"
				oncancel={() => (editing = false)}
			/>
		</div>
	{:else}
		<div class="mb-6 border border-black p-4 text-sm">
			<dl class="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
				<dt class="font-bold uppercase">Type</dt>
				<dd>{BIEN_TYPE_LABEL[b.type]}</dd>
				<dt class="font-bold uppercase">Appartient</dt>
				<dd>{BIEN_PROPRIETE_LABEL[b.propriete]}</dd>
				<dt class="font-bold uppercase">Acquis le</dt>
				<dd>{dateFormat.format(b.dateAcquisition)}, pour {amountFormat.format(b.valeurAcquisition)}</dd>
				<dt class="font-bold uppercase">Amortissement</dt>
				<dd>Linéaire sur {b.dureeAnnees} an{b.dureeAnnees > 1 ? 's' : ''}, jusqu'au {dateFormat.format(new Date(finAmortissement(b).getTime() - 86_400_000))}</dd>
				{#if b.factureId}
					<dt class="font-bold uppercase">Facture</dt>
					<dd><a href="/compta/factures/{b.factureId}">{b.factureNumero ?? `#${b.factureId}`}</a></dd>
				{/if}
				{#if b.dateSortie}
					<dt class="font-bold uppercase">Sorti le</dt>
					<dd>{dateFormat.format(b.dateSortie)}{b.motifSortie ? ` (${b.motifSortie})` : ''}</dd>
				{/if}
				<dt class="font-bold uppercase">Valeur aujourd'hui</dt>
				<dd class="font-bold">{data.valeurAujourdhui === null ? 'Pas encore acquis' : amountFormat.format(data.valeurAujourdhui)}</dd>
				{#if b.note}
					<dt class="font-bold uppercase">Note</dt>
					<dd class="whitespace-pre-line">{b.note}</dd>
				{/if}
			</dl>
			<div class="mt-4 flex flex-wrap gap-4 border-t border-black pt-3">
				<button type="button" onclick={() => (editing = true)} class="text-xs font-bold uppercase underline">Modifier</button>
				<form method="POST" action="?/delete" use:enhance={envoi('delete', `Retirer « ${b.nom} » du registre ? Il disparaîtra aussi des comptes annuels. Pour un bien vendu ou jeté, enregistre plutôt sa sortie.`)}>
					<button type="submit" disabled={pending.delete} class="text-xs font-bold text-red-700 uppercase underline disabled:opacity-50">
						{pending.delete ? 'Suppression…' : 'Supprimer'}
					</button>
				</form>
			</div>
		</div>
	{/if}

	<h2 class={h2}>Tableau d'amortissement</h2>
	<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
	<div class="mb-6 space-y-2 sm:hidden">
		{#each data.tableau as l (l.annee)}
			<div class="border border-black p-3 text-sm">
				<p class="font-bold">{l.annee}</p>
				<p class="mt-1">Début : {amountFormat.format(l.debut)}</p>
				<p class="mt-1">Amortissement : {amountFormat.format(l.dotation)}</p>
				{#if l.sortie}<p class="mt-1">Sortie : {amountFormat.format(l.sortie)}</p>{/if}
				<p class="mt-1 font-bold">Fin : {amountFormat.format(l.fin)}</p>
			</div>
		{/each}
	</div>
	<div class="mb-6 hidden overflow-x-auto sm:block">
		<table class="w-full border-collapse text-sm">
			<thead>
				<tr class="bg-black text-white uppercase">
					<th class="border border-black px-3 py-2 text-left">Année</th>
					<th class="border border-black px-3 py-2 text-right">Valeur au début</th>
					<th class="border border-black px-3 py-2 text-right">Amortissement</th>
					<th class="border border-black px-3 py-2 text-right">Sortie</th>
					<th class="border border-black px-3 py-2 text-right">Valeur au 31/12</th>
				</tr>
			</thead>
			<tbody>
				{#each data.tableau as l (l.annee)}
					<tr>
						<td class="border border-black px-3 py-2">{l.annee}</td>
						<td class="border border-black px-3 py-2 text-right">{amountFormat.format(l.debut)}</td>
						<td class="border border-black px-3 py-2 text-right">{amountFormat.format(l.dotation)}</td>
						<td class="border border-black px-3 py-2 text-right">{l.sortie ? amountFormat.format(l.sortie) : '—'}</td>
						<td class="border border-black px-3 py-2 text-right font-bold">{amountFormat.format(l.fin)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>

	<h2 class={h2}>Sortie</h2>
	{#if b.dateSortie}
		<div class="mb-6 border border-black p-4 text-sm">
			<p>Sorti le {dateFormat.format(b.dateSortie)}{b.motifSortie ? ` (${b.motifSortie})` : ''} : il ne vaut plus rien dans les comptes depuis ce jour.</p>
			<form method="POST" action="?/retour" class="mt-3" use:enhance={envoi('retour', 'Remettre ce bien en service ? Il reprend sa valeur dans les comptes.')}>
				<button type="submit" disabled={pending.retour} class="text-xs font-bold uppercase underline disabled:opacity-50">
					{pending.retour ? 'Enregistrement…' : 'Remettre en service'}
				</button>
			</form>
		</div>
	{:else}
		<form method="POST" action="?/sortie" class="mb-6 grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-2" use:enhance={envoi('sortie')}>
			<p class="text-sm text-gray-600 md:col-span-2">Vendu, mis au rebut, donné ou perdu : à partir de ce jour, il ne vaut plus rien dans les comptes.</p>
			<div>
				<label class={labelClass} for="dateSortie">Date de sortie</label>
				<input id="dateSortie" name="dateSortie" type="date" required value={data.todayIso} class={inputClass} />
			</div>
			<div>
				<label class={labelClass} for="motifSortie">Motif</label>
				<input id="motifSortie" name="motifSortie" type="text" required placeholder="Vendu, mis au rebut…" class={inputClass} />
			</div>
			<div class="md:col-span-2">
				<button type="submit" disabled={pending.sortie} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
					{pending.sortie ? 'Enregistrement…' : 'Enregistrer la sortie'}
				</button>
			</div>
		</form>
	{/if}
</section>
