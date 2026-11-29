<script lang="ts">
	import type { PageData } from './$types';
	import { FACTURE_STATUT_CLASS, FACTURE_STATUT_LABEL, factureStatutLabel } from '$lib/compta';

	let { data }: { data: PageData } = $props();

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const fmt = (d: Date | null) => (d ? dateFormat.format(d) : '—');

	const STATUTS = ['brouillon', 'validee', 'payee', 'annulee'] as const;
	function href(sens: string, statut: string | null): string {
		return `/compta/factures?sens=${sens}${statut ? `&statut=${statut}` : ''}`;
	}
	const tabClass = 'no-underline-fx border border-black px-3 py-2 text-sm transition-colors';
	const activeClass = 'bg-black text-white';
	const inactiveClass = 'hover:bg-black hover:text-white';

	// What's still owed, per direction: unpaid validated invoices.
	const enCours = $derived(data.factures.filter((f) => f.statut === 'validee').reduce((a, f) => a + f.total, 0));
</script>

<svelte:head>
	<title>Factures — Compta — Passport</title>
</svelte:head>

<section>
	<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">Factures</h1>
		<a href="/compta/factures/nouvelle" class="no-underline-fx btn-primary inline-block px-4 py-2 text-sm">Nouvelle facture</a>
	</div>

	<div class="mb-6 flex flex-wrap items-center gap-4">
		<nav class="flex flex-wrap gap-1">
			<a href={href('emise', data.statut)} class="{tabClass} {data.sens === 'emise' ? activeClass : inactiveClass}">Émises</a>
			<a href={href('recue', data.statut)} class="{tabClass} {data.sens === 'recue' ? activeClass : inactiveClass}">Reçues</a>
		</nav>
		<nav class="flex flex-wrap gap-1">
			<a href={href(data.sens, null)} class="{tabClass} {data.statut === null ? activeClass : inactiveClass}">Toutes</a>
			{#each STATUTS as s (s)}
				{#if !(data.sens === 'recue' && s === 'brouillon')}
					<a href={href(data.sens, s)} class="{tabClass} {data.statut === s ? activeClass : inactiveClass}">{FACTURE_STATUT_LABEL[s]}</a>
				{/if}
			{/each}
		</nav>
		{#if data.statut === null || data.statut === 'validee'}
			<p class="ml-auto text-sm">
				{data.sens === 'emise' ? 'À encaisser' : 'À payer'} : <span class="font-bold">{amountFormat.format(enCours)}</span>
			</p>
		{/if}
	</div>

	{#if data.factures.length > 0}
		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="space-y-2 sm:hidden">
			{#each data.factures as f (f.id)}
				<a
					href="/compta/factures/{f.id}"
					class="no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white {f.statut ===
					'annulee'
						? 'text-gray-500'
						: ''}"
				>
					<p class="font-bold">
						{f.numero ?? `brouillon #${f.id}`}{f.type === 'note_de_credit' ? ' (NC)' : ''}
					</p>
					<p class="mt-1">{f.tiers.nom}</p>
					<p class="mt-1 opacity-70">{fmt(f.dateEmission)} · échéance {fmt(f.dateEcheance)}</p>
					<p class="mt-1 flex items-center justify-between gap-2">
						<span class="font-bold">{amountFormat.format(f.total)}</span>
						<span class="text-xs font-bold uppercase">{factureStatutLabel(f.statut, f.type)}</span>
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
					{#each data.factures as f (f.id)}
						{@const cellLink = 'no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white'}
						<tr class="group {f.statut === 'annulee' ? 'text-gray-500' : ''}">
							<td class="border border-black p-0">
								<a href="/compta/factures/{f.id}" class={cellLink}>
									{f.numero ?? `brouillon #${f.id}`}{f.type === 'note_de_credit' ? ' (NC)' : ''}
								</a>
							</td>
							<td class="border border-black p-0">
								<a href="/compta/factures/{f.id}" class={cellLink}>{f.tiers.nom}</a>
							</td>
							<td class="border border-black p-0">
								<a href="/compta/factures/{f.id}" class={cellLink}>{fmt(f.dateEmission)}</a>
							</td>
							<td class="border border-black p-0">
								<a href="/compta/factures/{f.id}" class={cellLink}>{fmt(f.dateEcheance)}</a>
							</td>
							<td class="border border-black p-0">
								<a href="/compta/factures/{f.id}" class="{cellLink} text-right">{amountFormat.format(f.total)}</a>
							</td>
							<td class="border border-black p-0">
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
	{:else}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucune facture.</p>
	{/if}
</section>
