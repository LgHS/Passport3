<script lang="ts">
	import type { PageData } from './$types';
	import { FACTURE_STATUT_CLASS, FACTURE_STATUT_LABEL, factureStatutLabel } from '$lib/compta';

	let { data }: { data: PageData } = $props();

	const PAGE_SIZE = 20;

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const fmt = (d: Date | null) => (d ? dateFormat.format(d) : '—');

	const STATUTS = ['brouillon', 'validee', 'payee', 'annulee'] as const;
	function href(sens: string, statut: string | null): string {
		return `/compta/factures?sens=${sens}${statut ? `&statut=${statut}` : ''}`;
	}
	const filterClass = 'no-underline-fx shrink-0 border border-black px-3 py-1.5 font-bold uppercase transition-colors';
	const activeClass = 'bg-black text-white';
	const inactiveClass = 'hover:bg-black hover:text-white';

	// What's still owed, per direction: unpaid validated invoices.
	const enCours = $derived(data.factures.filter((f) => f.statut === 'validee').reduce((a, f) => a + f.total, 0));

	let page = $state(1);
	const pageCount = $derived(Math.max(1, Math.ceil(data.factures.length / PAGE_SIZE)));
	const pagedFactures = $derived(data.factures.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE));
	// Back to the first page whenever a filter changes the list.
	$effect(() => {
		void data.sens;
		void data.statut;
		page = 1;
	});
</script>

<svelte:head>
	<title>Factures — Compta — Passport</title>
</svelte:head>

{#snippet numero(f: PageData['factures'][number])}
	{f.numero ?? 'Sans numéro'}
	{#if f.type === 'note_de_credit'}<span class="block text-xs">note de crédit</span>{/if}
{/snippet}

<section>
	<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">Factures</h1>
		<a href="/compta/factures/nouvelle" class="no-underline-fx btn-primary inline-block px-4 py-2 text-sm">Nouvelle facture</a>
	</div>

	<div class="mb-4 flex flex-wrap gap-2 text-sm" role="group" aria-label="Sens des factures">
		<a
			href={href('emise', data.statut)}
			aria-current={data.sens === 'emise' ? 'true' : undefined}
			class="{filterClass} {data.sens === 'emise' ? activeClass : inactiveClass}">Émises</a
		>
		<a
			href={href('recue', data.statut)}
			aria-current={data.sens === 'recue' ? 'true' : undefined}
			class="{filterClass} {data.sens === 'recue' ? activeClass : inactiveClass}">Reçues</a
		>
	</div>
	<div class="mb-6 flex flex-wrap gap-2 text-sm" role="group" aria-label="Statut des factures">
		<a
			href={href(data.sens, null)}
			aria-current={data.statut === null ? 'true' : undefined}
			class="{filterClass} {data.statut === null ? activeClass : inactiveClass}">Toutes</a
		>
		{#each STATUTS as s (s)}
			{#if !(data.sens === 'recue' && s === 'brouillon')}
				<a
					href={href(data.sens, s)}
					aria-current={data.statut === s ? 'true' : undefined}
					class="{filterClass} {data.statut === s ? activeClass : inactiveClass}">{FACTURE_STATUT_LABEL[s]}</a
				>
			{/if}
		{/each}
	</div>

	{#if data.statut === null || data.statut === 'validee'}
		<p class="mb-4 text-sm">
			{data.sens === 'emise' ? 'À encaisser' : 'À payer'} : <span class="font-bold">{amountFormat.format(enCours)}</span>
		</p>
	{/if}

	{#if data.factures.length > 0}
		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="space-y-2 sm:hidden">
			{#each pagedFactures as f (f.id)}
				<a
					href="/compta/factures/{f.id}"
					class="no-underline-fx group block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white {f.statut ===
					'annulee'
						? 'text-gray-500'
						: ''}"
				>
					<p class="font-bold">{@render numero(f)}</p>
					<p class="mt-1">{f.tiers.nom}</p>
					<p class="mt-1 opacity-70">{fmt(f.dateEmission)} · échéance {fmt(f.dateEcheance)}</p>
					<p class="mt-1 flex items-center justify-between gap-2">
						<span class="font-bold">{amountFormat.format(f.total)}</span>
						<span class="text-xs font-bold uppercase {FACTURE_STATUT_CLASS[f.statut]} group-hover:text-white">{factureStatutLabel(f.statut, f.type)}</span>
					</p>
				</a>
			{/each}
		</div>

		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Numéro</th>
						<th class="border border-black px-3 py-2 text-left">{data.sens === 'emise' ? 'Client' : 'Fournisseur'}</th>
						<th class="border border-black px-3 py-2 text-left">Date</th>
						<th class="border border-black px-3 py-2 text-left">Échéance</th>
						<th class="border border-black px-3 py-2 text-right">Montant</th>
						<th class="border border-black px-3 py-2 text-left">Statut</th>
					</tr>
				</thead>
				<tbody>
					{#each pagedFactures as f (f.id)}
						{@const cellLink = 'no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white'}
						<tr class="group {f.statut === 'annulee' ? 'text-gray-500' : ''}">
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/factures/{f.id}" class={cellLink}>{@render numero(f)}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/factures/{f.id}" class={cellLink}>{f.tiers.nom}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/factures/{f.id}" class={cellLink}>{fmt(f.dateEmission)}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/factures/{f.id}" class={cellLink}>{fmt(f.dateEcheance)}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/factures/{f.id}" class="{cellLink} text-right">{amountFormat.format(f.total)}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a
									href="/compta/factures/{f.id}"
									class="{cellLink} {FACTURE_STATUT_CLASS[f.statut]}"
									>{factureStatutLabel(f.statut, f.type)}</a
								>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		{#if pageCount > 1}
			<div class="mt-4 flex items-center justify-between gap-4 text-sm">
				<button type="button" disabled={page <= 1} onclick={() => (page -= 1)} class="btn-primary px-4 py-2 disabled:opacity-50">
					Précédent
				</button>
				<span>Page {page} / {pageCount}</span>
				<button type="button" disabled={page >= pageCount} onclick={() => (page += 1)} class="btn-primary px-4 py-2 disabled:opacity-50">
					Suivant
				</button>
			</div>
		{/if}
	{:else}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucune facture.</p>
	{/if}
</section>
