<script lang="ts">
	import { pluriel } from '$lib/compta';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	type Etat = PageData['membres'][number]['etats'][number];

	// Same wording as ETAT_MOIS_LABEL (grilleCotisations.ts, server-only). A symbol alone would say
	// it by colour and shape only: each cell also carries its label for screen readers and on hover.
	const ETATS: Record<Etat, { label: string; symbole: string; classe: string }> = {
		paye: { label: 'Payé', symbole: '✓', classe: 'bg-green-600 text-white' },
		non_paye: { label: 'Non payé', symbole: '✗', classe: 'bg-red-600 text-white' },
		attendu: { label: 'Facturé, en attente', symbole: '…', classe: 'font-bold text-orange-700' },
		a_venir: { label: 'À venir', symbole: '·', classe: 'text-gray-500' },
		absent: { label: 'Absent', symbole: 'A', classe: 'bg-gray-100 text-gray-600' },
		exempte: { label: 'Exempté', symbole: 'E', classe: 'bg-gray-100 text-gray-600' },
		hors: { label: 'Pas encore membre', symbole: '–', classe: 'text-gray-500' }
	};

	const moisCourt = new Intl.DateTimeFormat('fr-BE', { month: 'short', timeZone: 'UTC' });
	const moisLong = new Intl.DateTimeFormat('fr-BE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
	const mois = $derived(data.mois.map((iso) => new Date(iso)));
	const periode = $derived(`${moisLong.format(mois[0])} à ${moisLong.format(mois[mois.length - 1])}`);

	let impayesSeulement = $state(false);
	const visibles = $derived(impayesSeulement ? data.membres.filter((m) => m.nonPayes > 0) : data.membres);
	const totalNonPayes = $derived(data.membres.reduce((a, m) => a + m.nonPayes, 0));

	const h2Class = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';
	const filtre = (actif: boolean) =>
		`border border-black px-3 py-1.5 text-xs font-bold uppercase ${actif ? 'bg-black text-white' : 'hover:bg-black hover:text-white'}`;
	const navLink = 'no-underline-fx border border-black px-3 py-1.5 text-xs font-bold uppercase hover:bg-black hover:text-white';
</script>

<svelte:head>
	<title>Cotisations — Comptabilité — Passport</title>
</svelte:head>

<h1 class="mb-2 bg-black px-4 py-3 text-base font-bold text-white uppercase">Cotisations par mois</h1>
<p class="mb-6 text-sm text-gray-600">
	Pour chaque membre, ce qui a été payé mois par mois. Un mois compte comme payé si une cotisation en couvre le 15. Rien n'est dû
	avant la date « membre depuis » (sinon, avant sa première cotisation), ni pendant une absence. Les deux se règlent par un admin
	sur la fiche du membre, dans Administration.
</p>

{#if data.depuisIndisponible}
	<p class="mb-6 border-4 border-black bg-red-600 px-4 py-3 text-sm font-bold text-white">
		Les dates « membre depuis » sont indisponibles pour le moment (Authentik ne répond pas). La grille part de la première cotisation
		de chacun : des mois peuvent manquer en début de période. Réessaie plus tard.
	</p>
{/if}

{#snippet cellule(etat: Etat, date: Date)}
	{@const e = ETATS[etat]}
	<span class="flex h-6 w-full items-center justify-center text-xs {e.classe}" title="{moisLong.format(date)} : {e.label}">
		<span aria-hidden="true">{e.symbole}</span>
		<span class="sr-only">{moisLong.format(date)} : {e.label}</span>
	</span>
{/snippet}

<nav class="mb-4 flex flex-wrap items-center gap-2" aria-label="Période">
	<a href="?depuis={data.nav.anneePrecedente}" class={navLink}>← Année</a>
	<a href="?depuis={data.nav.moisPrecedent}" class={navLink}>← Mois</a>
	<span class="px-2 text-sm font-bold">{periode}</span>
	<a href="?depuis={data.nav.moisSuivant}" class={navLink}>Mois →</a>
	<a href="?depuis={data.nav.anneeSuivante}" class={navLink}>Année →</a>
	{#if data.courant !== data.nav.aujourdhui}
		<a href="?depuis={data.nav.aujourdhui}" class="text-xs">Revenir à cette année</a>
	{/if}
</nav>

<div class="mb-4 flex flex-wrap items-center gap-2">
	<button type="button" class={filtre(!impayesSeulement)} onclick={() => (impayesSeulement = false)}>Tous</button>
	<button type="button" class={filtre(impayesSeulement)} onclick={() => (impayesSeulement = true)}>Avec des mois non payés</button>
	<span class="text-xs text-gray-500">
		{pluriel(data.membres.length, 'membre')} · {pluriel(totalNonPayes, 'mois non payé', 'mois non payés')} sur la période
	</span>
</div>

<ul class="mb-6 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Légende">
	{#each Object.values(ETATS) as e (e.label)}
		<li class="flex items-center gap-1">
			<span class="flex h-5 w-5 items-center justify-center {e.classe}" aria-hidden="true">{e.symbole}</span>
			{e.label}
		</li>
	{/each}
</ul>

{#if visibles.length === 0}
	<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
		{impayesSeulement ? 'Aucun mois non payé sur cette période.' : 'Aucun membre sur cette période.'}
	</p>
{:else}
	<!-- Mobile: one card per member, the twelve months in a row. -->
	<div class="space-y-2 sm:hidden">
		{#each visibles as m (m.id)}
			<div class="border border-black p-3 text-sm">
				<div class="mb-2 flex items-baseline justify-between gap-2">
					<a href="/compta/tiers/{m.id}" class="font-bold">{m.nom}</a>
					{#if m.nonPayes > 0}
						<span class="shrink-0 text-xs font-bold text-red-700">{pluriel(m.nonPayes, 'non payé', 'non payés')}</span>
					{/if}
				</div>
				<div class="grid grid-cols-12 gap-px">
					{#each mois as d, i (i)}
						<span class="text-center text-[10px] text-gray-500 uppercase" aria-hidden="true">{moisCourt.format(d).slice(0, 1)}</span>
					{/each}
					{#each m.etats as etat, i (i)}
						{@render cellule(etat, mois[i])}
					{/each}
				</div>
			</div>
		{/each}
	</div>

	<!-- From sm: a real table. -->
	<div class="hidden overflow-x-auto sm:block">
		<table class="w-full border-collapse text-sm">
			<thead>
				<tr class="bg-black text-white uppercase">
					<th class="border border-black px-3 py-2 text-left">Membre</th>
					{#each mois as d, i (i)}
						<th class="border border-black px-1 py-2 text-center text-[10px]">
							{moisCourt.format(d)}{#if i === 0 || d.getUTCMonth() === 0}<br />{d.getUTCFullYear()}{/if}
						</th>
					{/each}
					<th class="border border-black px-3 py-2 text-right">Non payés</th>
				</tr>
			</thead>
			<tbody>
				{#each visibles as m (m.id)}
					<tr>
						<td class="border border-black px-3 py-2">
							<a href="/compta/tiers/{m.id}">{m.nom}</a>{#if !m.actif}<span class="text-xs text-gray-500"> (inactif)</span>{/if}
						</td>
						{#each m.etats as etat, i (i)}
							<td class="border border-black p-0">{@render cellule(etat, mois[i])}</td>
						{/each}
						<td class="border border-black px-3 py-2 text-right {m.nonPayes > 0 ? 'font-bold text-red-700' : ''}">{m.nonPayes}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}
