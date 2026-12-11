<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import { pluriel } from '$lib/compta';
	import { RUBRIQUE_LABEL, RUBRIQUES_DEPENSES, RUBRIQUES_RECETTES } from '$lib/rubriques';
	import { categorieLabel, type Categorie } from '$lib/categories';
	import type { LignePatrimoine } from '$lib/comptesAnnuels';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	const c = $derived(data.comptes);
	const p = $derived(data.patrimoine);
	let submitting = $state(false);

	const PAGE_SIZE = 20;

	$effect(() => {
		if (form?.success) showToast('success', 'Annexe enregistrée.');
		else if (form?.error) showToast('error', form.error);
	});

	const numberFormat = new Intl.NumberFormat('fr-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
	const saisi = (n: number) => (n ? numberFormat.format(n) : '');
	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const j = $derived(data.journal);

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });

	// Where a calculated line comes from: what to correct when it's wrong.
	const SOURCES: Record<NonNullable<LignePatrimoine['calcule']>, { label: string; href: string | null }> = {
		liquidites: { label: 'Comptes banque et caisse', href: '/compta/banque' },
		placements: { label: 'Comptes de placement', href: '/compta/banque' },
		creances: { label: 'Factures émises non payées', href: '/compta/factures' },
		dettes_financieres: { label: 'Aucun emprunt suivi dans Passport', href: null },
		dettes_fournisseurs: { label: 'Factures reçues non payées', href: '/compta/factures' },
		dettes_membres: { label: 'Notes de frais à rembourser', href: '/compta/notes-de-frais' },
		dettes_fiscales: { label: 'Factures reçues non payées, catégories taxes et rémunérations', href: '/compta/factures' },
		machines_propres: { label: 'Registre des biens', href: '/compta/biens' },
		machines_autres: { label: 'Registre des biens', href: '/compta/biens' },
		mobilier_propres: { label: 'Registre des biens', href: '/compta/biens' },
		mobilier_autres: { label: 'Registre des biens', href: '/compta/biens' },
		garanties: { label: 'Registre des garanties', href: '/compta/garanties' }
	};

	const LABEL: Record<string, string> = RUBRIQUE_LABEL;
	const RECETTES = RUBRIQUES_RECETTES;
	const DEPENSES = RUBRIQUES_DEPENSES;

	// Indexed by the string keys above, so the two Record<Rubrique, number> are widened here.
	const recettes = $derived(j.recettes as Record<string, number>);
	const depenses = $derived(j.depenses as Record<string, number>);
	let rubrique = $state<string | null>(null);
	let page = $state(1);
	const lignes = $derived(rubrique ? j.lignes.filter((l) => l.rubrique === rubrique) : j.lignes);
	const pageCount = $derived(Math.max(1, Math.ceil(lignes.length / PAGE_SIZE)));
	const pagedLignes = $derived(lignes.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE));
	const nonLettre = $derived(j.recettes.non_lettre + j.depenses.non_lettre);
	const h2Class = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';
	const smallBtn = 'text-xs font-bold uppercase underline';
	const filtre = 'no-underline-fx shrink-0 border border-black px-3 py-1.5 font-bold uppercase transition-colors';
	const cellLink = 'no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white';

	// Clicking a heading filters the book on it; clicking it again (or « Tout afficher ») lifts the
	// filter. Back to the first page either way, like the audit's search.
	function filtrer(r: string | null) {
		rubrique = rubrique === r ? null : r;
		page = 1;
	}
</script>

{#snippet rubriques(liste: readonly string[], montants: Record<string, number>, nonLettreMontant: number)}
	<table class="w-full border-collapse text-sm">
		<thead>
			<tr class="bg-black text-white uppercase">
				<th class="border border-black px-3 py-2 text-left">Rubrique</th>
				<th class="border border-black px-3 py-2 text-right">Montant</th>
			</tr>
		</thead>
		<tbody>
			{#each [...liste, 'non_lettre'] as r (r)}
				{#if r !== 'non_lettre' || nonLettreMontant > 0}
					{@const actif = rubrique === r}
					{@const etat = actif ? 'bg-black font-bold text-white' : r === 'non_lettre' ? 'text-orange-700' : ''}
					<tr class="group">
						<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
							<button type="button" onclick={() => filtrer(r)} aria-pressed={actif} class="block w-full px-3 py-2 text-left transition-colors group-hover:bg-black group-hover:text-white {etat}">
								{LABEL[r]}
							</button>
						</td>
						<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
							<button type="button" onclick={() => filtrer(r)} tabindex="-1" class="block w-full px-3 py-2 text-right transition-colors group-hover:bg-black group-hover:text-white {etat}">
								{amountFormat.format(montants[r])}
							</button>
						</td>
					</tr>
				{/if}
			{/each}
		</tbody>
	</table>
{/snippet}

<svelte:head>
	<title>Journal {j.annee} — Compta — Passport</title>
</svelte:head>

<section>
	<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">Journal &amp; comptes {j.annee}</h1>
		<a href="/compta/journal/comptes-annuels?annee={j.annee}" class="no-underline-fx btn-primary inline-block px-4 py-2 text-sm">Comptes annuels PDF</a>
	</div>

	<div class="mb-6 flex flex-wrap gap-2 text-sm" role="group" aria-label="Exercice">
		{#each data.annees as a (a)}
			<a
				href="/compta/journal?annee={a}"
				aria-current={a === j.annee ? 'true' : undefined}
				class="{filtre} {a === j.annee ? 'bg-black text-white' : 'hover:bg-black hover:text-white'}">{a}</a
			>
		{/each}
	</div>

	{#if nonLettre > 0}
		<p class="mb-6 border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
			<span class="font-bold">{amountFormat.format(nonLettre)}</span> de mouvements ne sont pas encore lettrés : ils apparaissent en
			« Non lettré » et ne sont rangés dans aucune rubrique. <a href="/compta/banque">Lettre-les</a> avant de clôturer : d'ici là, le PDF des
			comptes annuels porte la mention « Projet ».
		</p>
	{/if}

	<div class="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
		<div>
			<h2 class={h2Class}>Recettes</h2>
			<p class="mb-4 text-sm text-gray-600">Total : {amountFormat.format(j.totalRecettes)}</p>
			{@render rubriques(RECETTES, recettes, j.recettes.non_lettre)}
		</div>
		<div>
			<h2 class={h2Class}>Dépenses</h2>
			<p class="mb-4 text-sm text-gray-600">Total : {amountFormat.format(j.totalDepenses)}</p>
			{@render rubriques(DEPENSES, depenses, j.depenses.non_lettre)}
		</div>
	</div>

	<h2 class={h2Class}>Par catégorie</h2>
	<p class="mb-4 text-sm text-gray-600">
		Le détail des mêmes montants, pour la déclaration d'impôt. La catégorie se choisit sur chaque ligne de facture ; un paiement est
		réparti entre les lignes de sa facture.
	</p>
	<div class="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
		{#each [{ titre: 'Recettes', montants: j.categories.recettes }, { titre: 'Dépenses', montants: j.categories.depenses }] as cote (cote.titre)}
			{@const lignesCat = Object.entries(cote.montants).filter(([, m]) => Math.abs(m) >= 0.005).sort(([a], [b]) => (a === 'sans' ? 1 : b === 'sans' ? -1 : 0))}
			<div>
				<h3 class="mb-2 text-sm font-bold uppercase">{cote.titre}</h3>
				{#if lignesCat.length > 0}
					<table class="w-full border-collapse text-sm">
						<tbody>
							{#each lignesCat as [code, montant] (code)}
								<tr>
									<td class="border border-black px-3 py-2 {code === 'sans' ? 'text-orange-700' : ''}">
										{code === 'sans' ? 'Sans catégorie' : categorieLabel(code as Categorie)}
									</td>
									<td class="border border-black px-3 py-2 text-right">{amountFormat.format(montant)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{:else}
					<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Rien de lettré cette année.</p>
				{/if}
			</div>
		{/each}
	</div>

	<div class="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
		<div class="border border-black p-4 text-sm">
			<h3 class="mb-4 text-sm font-bold uppercase">Résultat de l'exercice</h3>
			<p class="font-bold">{amountFormat.format(j.resultat)}</p>
			<p class="mt-1 text-xs text-gray-500">Recettes moins dépenses, virements internes exclus.</p>
		</div>
		<div class="border border-black p-4 text-sm">
			<h3 class="mb-4 text-sm font-bold uppercase">Comptes et caisses au {dateFormat.format(j.patrimoine.date)}</h3>
			<dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
				{#each j.patrimoine.comptes as cpt (cpt.nom)}
					<dt>{cpt.nom} <span class="text-gray-500">({cpt.type === 'caisse' ? 'caisse' : cpt.type === 'placement' ? 'placement' : 'banque'})</span></dt>
					<dd class="text-right">{amountFormat.format(cpt.solde)}</dd>
				{/each}
				<dt class="font-bold">Liquidités</dt><dd class="text-right font-bold">{amountFormat.format(j.patrimoine.liquidites)}</dd>
				{#if j.patrimoine.placements !== 0}
					<dt class="font-bold">Placements</dt><dd class="text-right font-bold">{amountFormat.format(j.patrimoine.placements)}</dd>
				{/if}
			</dl>
		</div>
	</div>

	<h2 class={h2Class}>Annexe des comptes annuels {j.annee}</h2>
	<form
		method="POST"
		action="?/annexe&annee={j.annee}"
		class="mb-6 border border-black p-4"
		use:enhance={() => {
			submitting = true;
			return async ({ update }) => {
				await update({ reset: false });
				submitting = false;
			};
		}}
	>
		<p class="mb-4 text-sm text-gray-600">
			Modèle minimum des petites associations (AR du 29 avril 2019, annexe 8). Les liquidités, placements, créances et dettes
			sont calculés d'après les comptes, factures et notes de frais, tels qu'ils étaient au jour de la clôture. Les machines,
			le mobilier et les garanties viennent des registres <a href="/compta/biens">Biens</a> et
			<a href="/compta/garanties">Garanties</a>. Une ligne calculée ne se saisit pas : si elle est fausse, corrige sa source.
			Les règles d'évaluation (points 1 et 2) sont rédigées d'après ce que Passport applique.
		</p>
		<div class="mb-6">
			<label class={labelClass} for="informationsComplementaires">3. Informations complémentaires <span class="text-xs font-normal normal-case">(optionnel)</span></label>
			<textarea id="informationsComplementaires" name="informationsComplementaires" rows="3" class={inputClass}>{c.informationsComplementaires}</textarea>
		</div>

		{#snippet tableauPatrimoine(titre: string, rows: typeof p.avoirs, total: number | null)}
			<!-- One table, stacked into cards on mobile: its inputs belong to the form, so they must not be
			     rendered twice (a hidden copy would still be submitted). -->
			<table class="mb-6 block w-full border-collapse text-sm sm:table">
				<thead class="hidden sm:table-header-group">
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">{titre}</th>
						<th class="border border-black px-3 py-2 text-right">Calculé</th>
						<th class="border border-black px-3 py-2 text-right">Saisi</th>
						<th class="border border-black px-3 py-2 text-right">Montant</th>
					</tr>
				</thead>
				<tbody class="block space-y-2 sm:table-row-group sm:space-y-0">
					<tr class="block bg-black px-3 py-2 font-bold text-white uppercase sm:hidden"><td class="block">{titre}</td></tr>
					{#each rows.filter((r) => !r.masque) as l (l.key)}
						<tr class="block border border-black p-3 sm:table-row sm:border-0 sm:p-0">
							<td class="block sm:table-cell sm:border sm:border-black sm:px-3 sm:py-2 {l.sousLigne ? 'sm:pl-8' : ''} {l.titre ? 'font-bold' : 'font-bold sm:font-normal'}">{l.sousLigne ? '– ' : ''}{l.label}</td>
							{#if l.titre}
								<td class="hidden border border-black sm:table-cell" colspan="3"></td>
							{:else}
								<td class="mt-1 block sm:mt-0 sm:table-cell sm:border sm:border-black sm:px-3 sm:py-2 sm:text-right">
									<span class="text-xs font-bold text-gray-600 uppercase sm:hidden">Calculé :</span>
									{l.calculeMontant === null ? '' : amountFormat.format(l.calculeMontant)}
								</td>
								<td class="mt-1 block sm:mt-0 sm:table-cell sm:border sm:border-black sm:px-3 sm:py-1 sm:text-right">
									{#if l.calcule}
										{@const src = SOURCES[l.calcule]}
										{#if src.href}
											<a href={src.href} class="text-xs">{src.label}</a>
										{:else}
											<span class="text-xs text-gray-500">{src.label}</span>
										{/if}
									{:else}
										<span class="mb-1 block text-xs font-bold text-gray-600 uppercase sm:hidden">Saisi</span>
										<input name="montant_{l.key}" type="text" inputmode="decimal" value={saisi(l.saisi)} placeholder="0,00" aria-label="{l.label} : montant saisi" class="w-28 border border-black px-2 py-1 text-right text-sm placeholder:text-gray-300" />
									{/if}
								</td>
								<td class="mt-1 block font-bold sm:mt-0 sm:table-cell sm:border sm:border-black sm:px-3 sm:py-2 sm:text-right">
									<span class="text-xs font-bold text-gray-600 uppercase sm:hidden">Montant :</span>
									{amountFormat.format(l.montant)}
								</td>
							{/if}
						</tr>
					{/each}
				</tbody>
				{#if total !== null}
					<tfoot class="mt-2 block sm:mt-0 sm:table-footer-group">
						<tr class="block border border-black bg-gray-100 p-3 font-bold sm:table-row sm:border-0 sm:bg-transparent sm:p-0">
							<td class="hidden border border-black px-3 py-2 text-right sm:table-cell" colspan="3">Total</td>
							<td class="block sm:table-cell sm:border sm:border-black sm:px-3 sm:py-2 sm:text-right">
								<span class="sm:hidden">Total :</span>
								{amountFormat.format(total)}
							</td>
						</tr>
					</tfoot>
				{/if}
			</table>
		{/snippet}

		<h3 class="mb-4 text-sm font-bold uppercase">4. État du patrimoine au 31 décembre {j.annee}</h3>
		{@render tableauPatrimoine('Avoirs', p.avoirs, p.totalAvoirs)}
		{@render tableauPatrimoine('Dettes', p.dettes, p.totalDettes)}

		<h3 class="mb-4 text-sm font-bold uppercase">5. Droits et engagements</h3>
		{@render tableauPatrimoine('Droits', p.droits, null)}
		{@render tableauPatrimoine('Engagements', p.engagements, null)}
		<label class={labelClass} for="droitsEngagementsTexte">Droits et engagements importants qui ne sont pas susceptibles d'être quantifiés</label>
		<textarea id="droitsEngagementsTexte" name="droitsEngagementsTexte" rows="3" class="{inputClass} mb-6">{c.droitsEngagementsTexte}</textarea>

		<div class="flex flex-wrap items-end gap-4">
			<div>
				<label class={labelClass} for="approuvesLe">Approuvés par l'assemblée générale le <span class="text-xs font-normal normal-case">(optionnel)</span></label>
				<input id="approuvesLe" name="approuvesLe" type="date" value={data.approuvesLeIso} class="border border-black px-3 py-2 text-sm" />
			</div>
			<button type="submit" disabled={submitting} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">{submitting ? 'Enregistrement…' : 'Enregistrer l’annexe'}</button>
			{#if c.updatedBy && c.updatedAt}
				<p class="text-xs text-gray-500">Dernière modification par {c.updatedBy}, le {dateFormat.format(c.updatedAt)}</p>
			{/if}
		</div>
	</form>

	<h2 class={h2Class}>Livre journal</h2>
	<div class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-gray-600">
		<span>{pluriel(lignes.length, 'écriture')}{rubrique ? ` en « ${LABEL[rubrique]} »` : ''}</span>
		{#if rubrique}<button type="button" onclick={() => filtrer(null)} class="{smallBtn} text-black">Tout afficher</button>{/if}
	</div>
	{#if lignes.length > 0}
		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="space-y-2 sm:hidden">
			{#each pagedLignes as l, i (`${l.id}-${i}`)}
				<a
					href="/compta/banque/mouvements/{l.id}"
					class="no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white {l.rubrique === 'non_lettre' ? 'text-orange-700' : ''}"
				>
					<p class="font-bold">{dateFormat.format(l.date)} · {l.compte}</p>
					<p class="mt-1">{l.libelle}{l.contrepartie ? ` · ${l.contrepartie}` : ''}</p>
					{#if l.detail}<p class="mt-1 text-xs opacity-70">{l.detail}</p>{/if}
					<p class="mt-1"><span class="font-bold uppercase">Rubrique :</span> {LABEL[l.rubrique]}{l.categorie ? ` · ${categorieLabel(l.categorie)}` : ''}</p>
					<p class="mt-1">
						<span class="font-bold uppercase">{l.montant >= 0 ? 'Recette' : 'Dépense'} :</span>
						{amountFormat.format(Math.abs(l.montant))}
					</p>
				</a>
			{/each}
		</div>

		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Date</th>
						<th class="border border-black px-3 py-2 text-left">Compte</th>
						<th class="border border-black px-3 py-2 text-left">Libellé</th>
						<th class="border border-black px-3 py-2 text-left">Rubrique</th>
						<th class="border border-black px-3 py-2 text-right">Recette</th>
						<th class="border border-black px-3 py-2 text-right">Dépense</th>
					</tr>
				</thead>
				<tbody>
					{#each pagedLignes as l, i (`${l.id}-${i}`)}
						{@const href = `/compta/banque/mouvements/${l.id}`}
						{@const ton = l.rubrique === 'non_lettre' ? 'text-orange-700' : ''}
						<tr class="group">
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white"><a {href} class="{cellLink} {ton} whitespace-nowrap">{dateFormat.format(l.date)}</a></td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white"><a {href} class="{cellLink} {ton}">{l.compte}</a></td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a {href} class="{cellLink} {ton}">
									{l.libelle}{l.contrepartie ? ` · ${l.contrepartie}` : ''}
									{#if l.detail}<span class="block text-xs opacity-70">{l.detail}</span>{/if}
								</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white"><a {href} class="{cellLink} {ton}">{LABEL[l.rubrique]}{#if l.categorie}<span class="block text-xs opacity-70">{categorieLabel(l.categorie)}</span>{/if}</a></td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a {href} class="{cellLink} {ton} text-right whitespace-nowrap">{l.montant >= 0 ? amountFormat.format(l.montant) : '\u00a0'}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a {href} class="{cellLink} {ton} text-right whitespace-nowrap">{l.montant < 0 ? amountFormat.format(-l.montant) : '\u00a0'}</a>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		{#if pageCount > 1}
			<div class="mt-4 flex items-center justify-between gap-4 text-sm">
				<button type="button" disabled={page <= 1} onclick={() => (page -= 1)} class="btn-primary px-4 py-2 disabled:opacity-50">Précédent</button>
				<span>Page {page} / {pageCount}</span>
				<button type="button" disabled={page >= pageCount} onclick={() => (page += 1)} class="btn-primary px-4 py-2 disabled:opacity-50">Suivant</button>
			</div>
		{/if}
	{:else}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucun mouvement sur cet exercice.</p>
	{/if}

	<div class="mt-4">
		<a href="/compta/journal/csv?annee={j.annee}" class="no-underline-fx {smallBtn}">Télécharger le journal CSV</a>
	</div>
</section>
