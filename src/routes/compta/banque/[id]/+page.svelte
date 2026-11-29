<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const c = $derived(data.compte);
	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const today = new Date().toLocaleDateString('en-CA');
	const iso = (d: Date) => d.toISOString().slice(0, 10);

	// svelte-ignore state_referenced_locally
	let importOpen = $state(form?.section === 'import');
	// svelte-ignore state_referenced_locally
	let mouvementOpen = $state(form?.section === 'mouvement' && !!form.error);
	// svelte-ignore state_referenced_locally
	let compteOpen = $state(form?.section === 'compte' && !!form.error);
	let importing = $state(false);

	$effect(() => {
		if (form?.success) showToast('success', form.success);
		else if (form?.error) showToast('error', form.error);
	});

	const v = (key: string) => form?.values?.[key] ?? '';
	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const h2Class = 'mb-4 flex flex-wrap items-center justify-between gap-2 bg-black px-4 py-3 text-base font-bold text-white uppercase';

	// Running balance, newest first: start from the current balance and walk back.
	const rows = $derived.by(() => {
		let solde = c.solde;
		return data.mouvements.map((m) => {
			const row = { m, solde };
			solde = Math.round((solde - m.montant) * 100) / 100;
			return row;
		});
	});
	const lettrageEtat = (m: (typeof data.mouvements)[number]) =>
		m.transfertId !== null ? 'Virement interne' : m.reste === 0 ? 'Lettré' : m.lettre > 0 ? 'Partiellement lettré' : 'À lettrer';
	const cellLink = 'no-underline-fx block px-3 py-2 transition-colors group-hover:bg-black group-hover:text-white';
</script>

<svelte:head>
	<title>{c.nom} — Compta — Passport</title>
</svelte:head>

<section>
	<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">
			{c.nom}
			<span class="ml-2 text-xs font-normal opacity-70">{c.type === 'banque' ? 'Banque' : 'Caisse'}{c.iban ? ` · ${c.iban}` : ''}</span>
		</h1>
		<a href="/compta/banque" class="text-sm">← Comptes</a>
	</div>

	<div class="mb-6 grid gap-4 sm:grid-cols-3">
		<div class="border border-black p-4">
			<p class="text-xs font-bold uppercase">Solde</p>
			<p class="text-base font-bold">{amountFormat.format(c.solde)}</p>
		</div>
		<div class="border border-black p-4">
			<p class="text-xs font-bold uppercase">À lettrer</p>
			<p class="text-base font-bold {c.nonLettres > 0 ? 'text-orange-700' : ''}">{c.nonLettres}</p>
		</div>
		<div class="flex flex-col items-start gap-2 text-sm">
			{#if c.type === 'banque'}
				<button type="button" onclick={() => (importOpen = !importOpen)} aria-expanded={importOpen} class="btn-primary px-4 py-2 text-sm">Importer un CSV Belfius</button>
			{/if}
			<button type="button" onclick={() => (mouvementOpen = !mouvementOpen)} aria-expanded={mouvementOpen} class="border border-black px-4 py-2 text-sm font-bold uppercase transition-colors hover:bg-black hover:text-white">Saisir un mouvement</button>
			<button type="button" onclick={() => (compteOpen = !compteOpen)} aria-expanded={compteOpen} class="text-xs font-bold uppercase underline">Modifier le compte</button>
		</div>
	</div>

	{#if importOpen}
		<form
			method="POST"
			action="?/importer"
			enctype="multipart/form-data"
			class="mb-6 border border-black p-4"
			use:enhance={() => {
				importing = true;
				return async ({ update }) => {
					await update({ reset: true });
					importing = false;
				};
			}}
		>
			<p class="mb-4 text-sm text-gray-600">
				Export CSV de Belfius Direct Net (historique du compte → Exporter). Les lignes déjà importées sont ignorées ;
				les entrées portant la communication structurée d'une facture sont lettrées automatiquement.
			</p>
			<label class={labelClass} for="fichier">Fichier CSV</label>
			<input id="fichier" name="fichier" type="file" accept=".csv,text/csv" required class="text-sm" />
			<button type="submit" disabled={importing} class="btn-primary mt-4 block px-4 py-2 text-sm disabled:opacity-50">{importing ? 'Import en cours…' : 'Importer'}</button>
			{#if form?.section === 'import' && form.erreurs && form.erreurs.length > 0}
				<ul class="mt-4 list-inside list-disc border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
					{#each form.erreurs as e, i (i)}<li>{e}</li>{/each}
				</ul>
			{/if}
		</form>
	{/if}

	{#if mouvementOpen}
		<form method="POST" action="?/ajouter" class="mb-6 grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-2" use:enhance>
			<div>
				<label class={labelClass} for="dateValeur">Date</label>
				<input id="dateValeur" name="dateValeur" type="date" value={v('dateValeur') || today} class={inputClass} />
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
				<label class={labelClass} for="contrepartieIban">IBAN contrepartie <span class="text-xs font-normal normal-case">(optionnel)</span></label>
				<input id="contrepartieIban" name="contrepartieIban" type="text" value={v('contrepartieIban')} class="{inputClass} font-mono uppercase" />
			</div>
			<div class="md:col-span-2">
				<label class={labelClass} for="communication">Communication <span class="text-xs font-normal normal-case">(optionnel)</span></label>
				<input id="communication" name="communication" type="text" value={v('communication')} class={inputClass} />
			</div>
			<div class="md:col-span-2"><button type="submit" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">Enregistrer</button></div>
		</form>
	{/if}

	{#if compteOpen}
		<form method="POST" action="?/update" class="mb-6 grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-2" use:enhance>
			<div>
				<label class={labelClass} for="type">Type</label>
				<select id="type" name="type" class={inputClass}>
					<option value="banque" selected={c.type === 'banque'}>Banque</option>
					<option value="caisse" selected={c.type === 'caisse'}>Caisse</option>
				</select>
			</div>
			<div>
				<label class={labelClass} for="nom">Nom</label>
				<input id="nom" name="nom" type="text" required value={v('nom') || c.nom} class={inputClass} />
			</div>
			<div>
				<label class={labelClass} for="iban">IBAN</label>
				<input id="iban" name="iban" type="text" value={v('iban') || c.iban || ''} class="{inputClass} font-mono uppercase" />
			</div>
			<div>
				<label class={labelClass} for="soldeOuverture">Solde d'ouverture (€)</label>
				<input id="soldeOuverture" name="soldeOuverture" type="text" inputmode="decimal" value={v('soldeOuverture') || String(c.soldeOuverture)} class={inputClass} />
			</div>
			<div>
				<label class={labelClass} for="dateOuverture">Date d'ouverture</label>
				<input id="dateOuverture" name="dateOuverture" type="date" value={v('dateOuverture') || iso(c.dateOuverture)} class={inputClass} />
			</div>
			<label class="flex items-center gap-2 self-end text-sm"><input type="checkbox" name="inactif" checked={!c.actif} /> Compte inactif</label>
			<div class="md:col-span-2"><button type="submit" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">Enregistrer</button></div>
		</form>
	{/if}

	<h2 class={h2Class}>Mouvements <span class="text-xs font-normal normal-case opacity-80">{data.mouvements.length} derniers</span></h2>
	{#if rows.length > 0}
		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="space-y-2 sm:hidden">
			{#each rows as { m, solde } (m.id)}
				<a
					href="/compta/banque/mouvements/{m.id}"
					class="no-underline-fx block border border-black p-3 text-sm transition-colors hover:bg-black hover:text-white"
				>
					<p class="font-bold">{dateFormat.format(m.dateValeur)}</p>
					<p class="mt-1">{m.libelle}</p>
					{#if m.communication}<p class="mt-1 text-xs opacity-70">{m.communication}</p>{/if}
					<p class="mt-1 opacity-70">{m.contrepartieNom ?? m.contrepartieIban ?? '—'}</p>
					<p class="mt-1"><span class="text-xs font-bold uppercase">Montant :</span> <span class={m.montant < 0 ? 'text-red-700' : 'text-green-700'}>{amountFormat.format(m.montant)}</span></p>
					<p class="mt-1"><span class="text-xs font-bold uppercase">Solde :</span> {amountFormat.format(solde)}</p>
					<p class="mt-1 text-xs font-bold uppercase {m.transfertId === null && m.reste !== 0 ? 'text-orange-700' : ''}">{lettrageEtat(m)}</p>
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
						<th class="border border-black px-3 py-2 text-center">Lettré</th>
					</tr>
				</thead>
				<tbody>
					{#each rows as { m, solde } (m.id)}
						<tr class="group">
							<td class="border border-black p-0">
								<a href="/compta/banque/mouvements/{m.id}" class="{cellLink} whitespace-nowrap">{dateFormat.format(m.dateValeur)}</a>
							</td>
							<td class="border border-black p-0">
								<a href="/compta/banque/mouvements/{m.id}" class={cellLink}>
									{m.libelle}
									{#if m.communication}<span class="block text-xs opacity-70">{m.communication}</span>{/if}
								</a>
							</td>
							<td class="border border-black p-0">
								<a href="/compta/banque/mouvements/{m.id}" class={cellLink}>{m.contrepartieNom ?? m.contrepartieIban ?? '—'}</a>
							</td>
							<td class="border border-black p-0">
								<a href="/compta/banque/mouvements/{m.id}" class="{cellLink} text-right {m.montant < 0 ? 'text-red-700' : 'text-green-700'}">{amountFormat.format(m.montant)}</a>
							</td>
							<td class="border border-black p-0">
								<a href="/compta/banque/mouvements/{m.id}" class="{cellLink} text-right">{amountFormat.format(solde)}</a>
							</td>
							<td class="border border-black p-0">
								<a
									href="/compta/banque/mouvements/{m.id}"
									title={lettrageEtat(m)}
									class="{cellLink} text-center {m.transfertId !== null ? 'text-gray-500' : m.reste !== 0 ? 'text-orange-700' : ''}"
								>
									<span aria-hidden="true">{m.transfertId !== null ? '⇄' : m.reste === 0 ? '✓' : m.lettre > 0 ? '◐' : '—'}</span>
									<span class="sr-only">{lettrageEtat(m)}</span>
								</a>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucun mouvement.</p>
	{/if}
</section>
