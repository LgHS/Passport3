<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { showToast } from '$lib/stores/toast.svelte';
	import { pluriel } from '$lib/compta';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const PAGE_SIZE = 20;

	const c = $derived(data.compte);
	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });

	// svelte-ignore state_referenced_locally
	let importOpen = $state(form?.section === 'import' && !!form.error);
	// svelte-ignore state_referenced_locally
	let mouvementOpen = $state(form?.section === 'mouvement' && !!form.error);
	// svelte-ignore state_referenced_locally
	let compteOpen = $state(form?.section === 'compte' && !!form.error);
	let importing = $state(false);
	let savingMouvement = $state(false);
	let savingCompte = $state(false);
	let fichierNom = $state<string | null>(null);
	let page = $state(1);

	$effect(() => {
		if (form?.success) showToast('success', form.success);
		else if (form?.error) showToast('error', form.error);
	});

	// Keeps a form's submit button busy for the round-trip, and closes the form once it worked.
	function busy(set: (v: boolean) => void, close: () => void, reset = false): SubmitFunction {
		return () => {
			set(true);
			return async ({ result, update }) => {
				await update({ reset });
				set(false);
				if (result.type === 'success') close();
			};
		};
	}

	const v = (key: string) => form?.values?.[key] ?? '';
	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const h2Class = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';
	const smallBtn = 'text-xs font-bold uppercase underline';

	// Running balance, newest first: start from the current balance and walk back.
	const rows = $derived.by(() => {
		let solde = c.solde;
		return data.mouvements.map((m) => {
			const row = { m, solde };
			solde = Math.round((solde - m.montant) * 100) / 100;
			return row;
		});
	});
	const pageCount = $derived(Math.max(1, Math.ceil(rows.length / PAGE_SIZE)));
	const pagedRows = $derived(rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE));

	const lettrageEtat = (m: (typeof data.mouvements)[number]) =>
		m.transfertId !== null ? 'Virement interne' : m.reste === 0 ? 'Lettré' : m.lettre > 0 ? 'Partiel' : 'À lettrer';
	const aLettrer = (m: (typeof data.mouvements)[number]) => m.transfertId === null && m.reste !== 0;
	const cellLink = 'no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white';
	const erreursImport = $derived(form?.section === 'import' && form.erreurs ? form.erreurs : []);
</script>

{#snippet submit(pending: boolean, idle: string, working: string)}
	<button type="submit" disabled={pending} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
		{pending ? working : idle}
	</button>
{/snippet}

<svelte:head>
	<title>{c.nom} — Compta — Passport</title>
</svelte:head>

<section>
	<a href="/compta/banque" class="mb-4 inline-block text-sm">← Retour aux comptes</a>

	<div class="mb-2 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">{c.nom}</h1>
		{#if c.type !== 'caisse' && !importOpen}
			<button type="button" onclick={() => (importOpen = true)} class="btn-primary px-4 py-2 text-sm">Importer un CSV Belfius</button>
		{/if}
	</div>
	<p class="mb-6 text-sm text-gray-600">
		{{ banque: 'Banque', caisse: 'Caisse', placement: 'Placement' }[c.type]}{#if c.iban}{' · '}<span class="font-mono">{c.iban}</span>{/if}{c.actif ? '' : ' · inactif'}
	</p>

	{#if erreursImport.length > 0}
		<div class="mb-6 border-4 border-black bg-red-600 px-4 py-3 text-sm font-bold text-white">
			<p>{pluriel(erreursImport.length, 'ligne du fichier n’a pas pu être lue', 'lignes du fichier n’ont pas pu être lues')} :</p>
			<ul class="mt-2 list-inside list-disc font-normal">
				{#each erreursImport as e, i (i)}<li>{e}</li>{/each}
			</ul>
		</div>
	{/if}

	{#if importOpen}
		<form
			method="POST"
			action="?/importer"
			enctype="multipart/form-data"
			class="mb-6 border border-black p-4"
			use:enhance={busy(
				(b) => (importing = b),
				() => {
					importOpen = false;
					fichierNom = null;
				},
				true
			)}
		>
			<h3 class="mb-4 text-sm font-bold uppercase">Importer un relevé</h3>
			<div class="mb-4">
				<label class={labelClass} for="fichier">Fichier CSV</label>
				<!-- The native file input laid over its own box, like the photos of /incidents: styled,
				     and still focusable from the keyboard. -->
				<div
					class="relative flex h-24 w-full items-center justify-center border border-dashed border-black px-3 text-center text-sm hover:bg-gray-100 focus-within:bg-gray-100"
				>
					{fichierNom ?? 'Choisir un fichier'}
					<input
						id="fichier"
						name="fichier"
						type="file"
						accept=".csv,text/csv"
						required
						onchange={(e) => (fichierNom = e.currentTarget.files?.[0]?.name ?? null)}
						class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
					/>
				</div>
				<p class="mt-1 text-xs text-gray-500">
					Export CSV de Belfius Direct Net (historique du compte, puis Exporter). Les lignes déjà importées sont ignorées ;
					les entrées portant la communication structurée d'une facture sont lettrées automatiquement.
				</p>
			</div>
			<div class="flex flex-wrap items-center gap-4">
				{@render submit(importing, 'Importer', 'Import…')}
				<button
					type="button"
					onclick={() => {
						importOpen = false;
						fichierNom = null;
					}}
					class="text-sm underline">Annuler</button
				>
			</div>
		</form>
	{/if}

	<div class="mb-6 border border-black p-4 text-sm">
		<p><span class="font-bold uppercase">Solde :</span> <span class="font-bold">{amountFormat.format(c.solde)}</span></p>
		<p class="mt-1 {c.nonLettres > 0 ? 'text-orange-700' : ''}"><span class="font-bold uppercase">À lettrer :</span> {pluriel(c.nonLettres, 'mouvement')}</p>
		{#if !compteOpen}
			<div class="mt-4">
				<button type="button" onclick={() => (compteOpen = true)} class={smallBtn}>Modifier</button>
			</div>
		{/if}
	</div>

	{#if compteOpen}
		<form
			method="POST"
			action="?/update"
			class="mb-6 border border-black p-4"
			use:enhance={busy((b) => (savingCompte = b), () => (compteOpen = false))}
		>
			<h3 class="mb-4 text-sm font-bold uppercase">Modifier le compte</h3>
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				<div>
					<label class={labelClass} for="type">Type</label>
					<select id="type" name="type" class={inputClass}>
						<option value="banque" selected={c.type === 'banque'}>Banque</option>
						<option value="caisse" selected={c.type === 'caisse'}>Caisse</option>
						<option value="placement" selected={c.type === 'placement'}>Placement (épargne, compte à terme)</option>
					</select>
				</div>
				<div>
					<label class={labelClass} for="nom">Nom</label>
					<input id="nom" name="nom" type="text" required value={v('nom') || c.nom} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="iban">IBAN <span class="text-xs font-normal normal-case">(optionnel)</span></label>
					<input id="iban" name="iban" type="text" value={v('iban') || c.iban || ''} class="{inputClass} font-mono uppercase" />
					<p class="mt-1 text-xs text-gray-500">Pour un compte bancaire. Une caisse n'en a pas.</p>
				</div>
				<div>
					<label class={labelClass} for="soldeOuverture">Solde d'ouverture (€)</label>
					<input id="soldeOuverture" name="soldeOuverture" type="text" inputmode="decimal" value={v('soldeOuverture') || String(c.soldeOuverture)} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="dateOuverture">Date d'ouverture</label>
					<input id="dateOuverture" name="dateOuverture" type="date" value={v('dateOuverture') || data.dateOuverture} class={inputClass} />
				</div>
				<label for="inactif" class="flex items-center gap-2 self-end text-sm">
					<input id="inactif" type="checkbox" name="inactif" checked={!c.actif} /> Compte inactif
				</label>
				<div class="flex flex-wrap items-center gap-4 md:col-span-2">
					{@render submit(savingCompte, 'Enregistrer', 'Enregistrement…')}
					<button type="button" onclick={() => (compteOpen = false)} class="text-sm underline">Annuler</button>
				</div>
			</div>
		</form>
	{/if}

	<h2 class={h2Class}>Mouvements</h2>
	{#if rows.length > 0}
		<p class="mb-4 text-sm text-gray-600">
			{pluriel(rows.length, 'mouvement')}{rows.length >= data.mouvementsMax ? `, les ${data.mouvementsMax} plus récents seulement` : ''}
		</p>

		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="space-y-2 sm:hidden">
			{#each pagedRows as { m, solde } (m.id)}
				<a
					href="/compta/banque/mouvements/{m.id}"
					class="no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white"
				>
					<p class="font-bold">{dateFormat.format(m.dateValeur)}</p>
					<p class="mt-1">{m.libelle}</p>
					{#if m.communication}<p class="mt-1 text-xs opacity-70">{m.communication}</p>{/if}
					<p class="mt-1 opacity-70">{m.contrepartieNom ?? m.contrepartieIban ?? '—'}</p>
					<p class="mt-1"><span class="font-bold uppercase">Montant :</span> {amountFormat.format(m.montant)}</p>
					<p class="mt-1"><span class="font-bold uppercase">Solde :</span> {amountFormat.format(solde)}</p>
					<p class="mt-1 {aLettrer(m) ? 'text-orange-700' : ''}"><span class="font-bold uppercase">Lettrage :</span> {lettrageEtat(m)}</p>
					{#each data.cibles[m.id] ?? [] as cible, i (i)}<p class="mt-1 text-xs opacity-70">{cible}</p>{/each}
				</a>
			{/each}
		</div>

		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Date</th>
						<th class="border border-black px-3 py-2 text-left">Libellé</th>
						<th class="border border-black px-3 py-2 text-left">Contrepartie</th>
						<th class="border border-black px-3 py-2 text-right">Montant</th>
						<th class="border border-black px-3 py-2 text-right">Solde</th>
						<th class="border border-black px-3 py-2 text-left">Lettrage</th>
					</tr>
				</thead>
				<tbody>
					{#each pagedRows as { m, solde } (m.id)}
						<tr class="group">
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/mouvements/{m.id}" class="{cellLink} whitespace-nowrap">{dateFormat.format(m.dateValeur)}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/mouvements/{m.id}" class={cellLink}>
									{m.libelle}
									{#if m.communication}<span class="block text-xs opacity-70">{m.communication}</span>{/if}
								</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/mouvements/{m.id}" class={cellLink}>{m.contrepartieNom ?? m.contrepartieIban ?? '—'}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/mouvements/{m.id}" class="{cellLink} text-right whitespace-nowrap">{amountFormat.format(m.montant)}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/mouvements/{m.id}" class="{cellLink} text-right whitespace-nowrap">{amountFormat.format(solde)}</a>
							</td>
							<td class="border border-black p-0 transition-colors group-hover:bg-black group-hover:text-white">
								<a href="/compta/banque/mouvements/{m.id}" class="{cellLink} {aLettrer(m) ? 'text-orange-700' : ''}">
									<span class="whitespace-nowrap">{lettrageEtat(m)}</span>
									{#each data.cibles[m.id] ?? [] as cible, i (i)}<span class="block text-xs opacity-70">{cible}</span>{/each}
								</a>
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
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucun mouvement.</p>
	{/if}

	{#if mouvementOpen}
		<form
			method="POST"
			action="?/ajouter"
			class="mt-4 border border-black p-4"
			use:enhance={busy((b) => (savingMouvement = b), () => (mouvementOpen = false))}
		>
			<h3 class="mb-4 text-sm font-bold uppercase">Saisir un mouvement</h3>
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				<div>
					<label class={labelClass} for="dateValeur">Date</label>
					<input id="dateValeur" name="dateValeur" type="date" value={v('dateValeur') || data.today} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="sens">Sens</label>
					<select id="sens" name="sens" class={inputClass}>
						<option value="entree" selected={v('sens') !== 'sortie'}>Entrée (+)</option>
						<option value="sortie" selected={v('sens') === 'sortie'}>Sortie (−)</option>
					</select>
				</div>
				<div>
					<label class={labelClass} for="montant">Montant (€)</label>
					<input id="montant" name="montant" type="text" inputmode="decimal" required value={v('montant')} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="libelle">Libellé</label>
					<input id="libelle" name="libelle" type="text" required value={v('libelle')} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="contrepartieNom">Contrepartie <span class="text-xs font-normal normal-case">(optionnel)</span></label>
					<input id="contrepartieNom" name="contrepartieNom" type="text" value={v('contrepartieNom')} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="contrepartieIban">IBAN de la contrepartie <span class="text-xs font-normal normal-case">(optionnel)</span></label>
					<input id="contrepartieIban" name="contrepartieIban" type="text" value={v('contrepartieIban')} class="{inputClass} font-mono uppercase" />
				</div>
				<div class="md:col-span-2">
					<label class={labelClass} for="communication">Communication <span class="text-xs font-normal normal-case">(optionnel)</span></label>
					<input id="communication" name="communication" type="text" value={v('communication')} class={inputClass} />
				</div>
				<div class="flex flex-wrap items-center gap-4 md:col-span-2">
					{@render submit(savingMouvement, 'Enregistrer', 'Enregistrement…')}
					<button type="button" onclick={() => (mouvementOpen = false)} class="text-sm underline">Annuler</button>
				</div>
			</div>
		</form>
	{:else}
		<div class="mt-4">
			<button type="button" onclick={() => (mouvementOpen = true)} class={smallBtn}>Saisir un mouvement</button>
		</div>
	{/if}
</section>
