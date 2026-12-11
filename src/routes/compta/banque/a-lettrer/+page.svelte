<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import { pluriel } from '$lib/compta';
	import { RUBRIQUE_LABEL, RUBRIQUES_DEPENSES, RUBRIQUES_RECETTES } from '$lib/rubriques';
	import TiersPicker from '$lib/components/compta/TiersPicker.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	type Filtre = 'tous' | 'proposes' | 'entrees' | 'sorties';
	let filtre = $state<Filtre>('tous');
	let coches = $state<number[]>([]);
	let envoi = $state<'accepter' | 'autre' | number | null>(null);

	type Mvt = PageData['mouvements'][number];
	// What each row is matched to; until changed, its proposition if it has one.
	let choix = $state<Record<number, string>>({});
	const typeDe = (m: Mvt) => choix[m.id] ?? (m.suggestion ? 'proposition' : '');
	let dureeNombre = $state<Record<number, string>>({});
	const UNITES = [
		{ id: 'mois', un: 'mois', plusieurs: 'mois' },
		{ id: 'trimestre', un: 'trimestre', plusieurs: 'trimestres' },
		{ id: 'semestre', un: 'semestre', plusieurs: 'semestres' },
		{ id: 'annee', un: 'an', plusieurs: 'ans' }
	];

	// Invoices on the movement's side, the counterparty's first.
	function facturesPour(m: Mvt) {
		return data.factures
			.filter((f) => f.entree === m.montant > 0)
			.sort((a, b) => Number(b.tiersId === m.tiersId) - Number(a.tiersId === m.tiersId));
	}
	function notesPour(m: Mvt) {
		return [...data.notes].sort((a, b) => Number(b.tiersId === m.tiersId) - Number(a.tiersId === m.tiersId));
	}

	$effect(() => {
		if (form?.success) showToast('success', form.success);
		else if (form?.error) showToast('error', form.error);
	});

	const visibles = $derived(
		data.mouvements.filter((m) =>
			filtre === 'proposes' ? m.suggestion !== null : filtre === 'entrees' ? m.montant > 0 : filtre === 'sorties' ? m.montant < 0 : true
		)
	);
	// A movement matched since (by this page or elsewhere) leaves the list: its box goes with it.
	$effect(() => {
		const presents = new Set(data.mouvements.map((m) => m.id));
		if (coches.some((id) => !presents.has(id))) coches = coches.filter((id) => presents.has(id));
	});
	const tousCoches = $derived(visibles.length > 0 && visibles.every((m) => coches.includes(m.id)));
	const avecProposition = $derived(coches.filter((id) => data.mouvements.find((m) => m.id === id)?.suggestion).length);

	function toutCocher(oui: boolean) {
		const ids = visibles.map((m) => m.id);
		coches = oui ? [...new Set([...coches, ...ids])] : coches.filter((id) => !ids.includes(id));
	}

	function cocherProposes() {
		coches = [...new Set([...coches, ...visibles.filter((m) => m.suggestion).map((m) => m.id)])];
	}

	const FILTRES: { id: Filtre; label: string }[] = [
		{ id: 'tous', label: 'Tous' },
		{ id: 'proposes', label: 'Avec proposition' },
		{ id: 'entrees', label: 'Entrées' },
		{ id: 'sorties', label: 'Sorties' }
	];

	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const td = 'block sm:table-cell sm:border sm:border-black sm:px-3 sm:py-2';
	const petitLabel = 'mb-1 block text-[10px] font-bold uppercase';
	const champ = 'w-full border border-black px-2 py-1 text-sm placeholder:text-gray-300';
</script>

<svelte:head>
	<title>À lettrer — Compta — Passport</title>
</svelte:head>

<section>
	<a href="/compta/banque" class="mb-4 inline-block text-sm">← Retour à Banque &amp; caisse</a>
	<h1 class="mb-2 bg-black px-4 py-3 text-base font-bold text-white uppercase">À lettrer</h1>
	<p class="mb-6 text-sm text-gray-600">
		Les mouvements de tous les comptes qui ne sont pas encore entièrement lettrés, du plus ancien au plus récent. Pour chacun,
		choisis à quoi il correspond puis « Lettrer ». Coche-en plusieurs pour accepter leurs propositions ou les ranger ensemble
		en « Autre ». Pour une garantie ou un partage entre plusieurs documents, ouvre le mouvement.
	</p>

	{#if data.mouvements.length === 0}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Tout est lettré.</p>
	{:else}
		<div class="mb-4 flex flex-wrap gap-2 text-sm" role="group" aria-label="Filtrer les mouvements">
			{#each FILTRES as f (f.id)}
				<button
					type="button"
					onclick={() => (filtre = f.id)}
					aria-pressed={filtre === f.id}
					class="shrink-0 border border-black px-3 py-1.5 font-bold uppercase transition-colors {filtre === f.id ? 'bg-black text-white' : 'hover:bg-black hover:text-white'}"
				>
					{f.label}
				</button>
			{/each}
		</div>

		<form
			method="POST"
			use:enhance={({ submitter }) => {
				const action = submitter?.getAttribute('formaction') ?? '';
				envoi = action.includes('ligne') ? Number(submitter?.getAttribute('value')) : action.includes('autre') ? 'autre' : 'accepter';
				return async ({ result, update }) => {
					await update({ reset: false });
					if (result.type === 'success') coches = [];
					envoi = null;
				};
			}}
		>
			<div class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
				<label class="flex items-center gap-2">
					<input type="checkbox" checked={tousCoches} onchange={(e) => toutCocher(e.currentTarget.checked)} />
					Tout cocher ({visibles.length})
				</label>
				<button type="button" onclick={cocherProposes} class="text-xs font-bold uppercase underline">Cocher ceux qui ont une proposition</button>
				<span class="text-gray-600">{pluriel(coches.length, 'coché')}</span>
			</div>

			{#if visibles.length === 0}
				<p class="mb-6 border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucun mouvement pour ce filtre.</p>
			{:else}
				<!-- One table of fields (a box per row), stacked as cards below sm (docs/DESIGN.md, the journal's annex). -->
				<table class="mb-6 block w-full border-collapse text-sm sm:table">
					<thead class="hidden sm:table-header-group">
						<tr class="bg-black text-white uppercase">
							<th class="border border-black px-3 py-2 text-left"><span class="sr-only">Cocher</span></th>
							<th class="border border-black px-3 py-2 text-left">Date</th>
							<th class="border border-black px-3 py-2 text-left">Mouvement</th>
							<th class="border border-black px-3 py-2 text-right">À lettrer</th>
							<th class="border border-black px-3 py-2 text-left">Correspond à</th>
						</tr>
					</thead>
					<tbody class="block space-y-2 sm:table-row-group sm:space-y-0">
						{#each visibles as m (m.id)}
							{@const type = typeDe(m)}
							{@const entree = m.montant > 0}
							<tr class="block border border-black p-3 sm:table-row sm:border-0 sm:p-0 {coches.includes(m.id) ? 'bg-gray-100' : ''}">
								<td class="{td} sm:w-10">
									<label class="flex items-center gap-2 sm:justify-center">
										<input type="checkbox" name="ids" value={m.id} bind:group={coches} aria-label="Cocher le mouvement du {dateFormat.format(m.dateValeur)}, {amountFormat.format(m.montant)}" />
										<span class="font-bold sm:hidden">{dateFormat.format(m.dateValeur)} · {m.compteNom}</span>
									</label>
								</td>
								<td class="hidden sm:table-cell sm:border sm:border-black sm:px-3 sm:py-2 sm:whitespace-nowrap">
									{dateFormat.format(m.dateValeur)}
									<span class="block text-xs text-gray-500">{m.compteNom}</span>
								</td>
								<td class="{td} mt-1 sm:mt-0">
									<a href="/compta/banque/mouvements/{m.id}">{m.libelle}</a>
									{#if m.contrepartie}<span class="block text-xs text-gray-600">{m.contrepartie}</span>{/if}
									{#if m.communication}<span class="block font-mono text-xs text-gray-500">{m.communication}</span>{/if}
								</td>
								<td class="{td} mt-1 font-bold sm:mt-0 sm:text-right sm:whitespace-nowrap {m.montant > 0 ? 'text-green-700' : ''}">
									{m.montant > 0 ? '+' : '−'}{amountFormat.format(m.reste)}
									{#if m.reste < Math.abs(m.montant)}<span class="block text-xs font-normal text-gray-500">sur {amountFormat.format(Math.abs(m.montant))}</span>{/if}
								</td>
								<td class="{td} mt-2 sm:mt-0 sm:min-w-72">
									<label class={petitLabel} for="type_{m.id}">Correspond à</label>
									<select id="type_{m.id}" name="type_{m.id}" value={type} onchange={(e) => (choix[m.id] = e.currentTarget.value)} class={champ}>
										<option value="">Choisir…</option>
										{#if m.suggestion}<option value="proposition">Proposition : {m.suggestion.label}</option>{/if}
										<option value="facture">Une facture</option>
										{#if entree}<option value="cotisation">Une cotisation</option>{:else}<option value="note_de_frais">Une note de frais</option>{/if}
										<option value="autre">Autre (frais, don…)</option>
									</select>

									{#if type === 'proposition' && m.suggestion}
										<p class="mt-1 text-xs text-gray-500">
											{#if m.suggestion.href}<a href={m.suggestion.href}>Voir</a> · {/if}{m.suggestion.raison}{m.suggestion.montant < m.reste ? ` · ${amountFormat.format(m.suggestion.montant)}` : ''}
										</p>
									{:else if type === 'facture'}
										{@const liste = facturesPour(m)}
										<label class="{petitLabel} mt-2" for="facture_{m.id}">Facture</label>
										{#if liste.length === 0}
											<p class="text-xs text-gray-500">Aucune facture {entree ? 'émise' : 'reçue'} en attente de paiement.</p>
										{:else}
											<select id="facture_{m.id}" name="facture_{m.id}" class={champ}>
												{#each liste as f (f.id)}<option value={f.id}>{f.label} · {amountFormat.format(f.du)}</option>{/each}
											</select>
										{/if}
									{:else if type === 'note_de_frais'}
										{@const liste = notesPour(m)}
										<label class="{petitLabel} mt-2" for="note_{m.id}">Note de frais</label>
										{#if liste.length === 0}
											<p class="text-xs text-gray-500">Aucune note de frais acceptée à rembourser.</p>
										{:else}
											<select id="note_{m.id}" name="note_{m.id}" class={champ}>
												{#each liste as n (n.id)}<option value={n.id}>{n.label} · {amountFormat.format(n.reste)}</option>{/each}
											</select>
										{/if}
									{:else if type === 'cotisation'}
										{@const nombre = Number(dureeNombre[m.id] ?? '1')}
										<label class="{petitLabel} mt-2" for="personne_{m.id}">Personne</label>
										<TiersPicker id="personne_{m.id}" name="personne_{m.id}" tiers={data.personnes} value={m.tiersId ? String(m.tiersId) : ''} vide="Aucune personne ne correspond." />
										<div class="mt-2 flex flex-wrap items-end gap-2">
											<div>
												<label class={petitLabel} for="duree_{m.id}">Durée</label>
												<div class="flex gap-1">
													<input id="duree_{m.id}" name="dureeNombre_{m.id}" type="number" min="1" max="60" value={dureeNombre[m.id] ?? '1'} oninput={(e) => (dureeNombre[m.id] = e.currentTarget.value)} class="w-16 border border-black px-2 py-1 text-sm" />
													<select name="dureeUnite_{m.id}" aria-label="Unité de la durée" class="border border-black px-2 py-1 text-sm">
														{#each UNITES as u (u.id)}<option value={u.id}>{nombre >= 2 ? u.plusieurs : u.un}</option>{/each}
													</select>
												</div>
											</div>
											<div>
												<label class={petitLabel} for="debut_{m.id}">Début <span class="font-normal normal-case">(optionnel)</span></label>
												<input id="debut_{m.id}" name="debut_{m.id}" type="date" class="border border-black px-2 py-1 text-sm" />
											</div>
										</div>
										<p class="mt-1 text-xs text-gray-500">Sans date, elle suit sa dernière cotisation.</p>
									{:else if type === 'autre'}
										<label class="{petitLabel} mt-2" for="libelle_{m.id}">À quoi</label>
										<input id="libelle_{m.id}" name="libelle_{m.id}" type="text" maxlength="200" placeholder={entree ? 'Don en liquide…' : 'Frais bancaires…'} class={champ} />
										<label class="{petitLabel} mt-2" for="rubrique_{m.id}">Rubrique</label>
										<select id="rubrique_{m.id}" name="rubrique_{m.id}" class={champ}>
											<option value="">Par défaut ({entree ? 'autres recettes' : 'autres dépenses'})</option>
											{#each entree ? RUBRIQUES_RECETTES : RUBRIQUES_DEPENSES as r (r)}<option value={r}>{RUBRIQUE_LABEL[r]}</option>{/each}
										</select>
									{/if}

									{#if type}
										<button type="submit" formaction="?/ligne" name="ligne" value={m.id} disabled={envoi !== null} class="btn-primary mt-2 px-3 py-1.5 text-xs font-bold uppercase disabled:opacity-50">
											{envoi === m.id ? 'Lettrage…' : 'Lettrer'}
										</button>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}

			<!-- Ticked under another filter: still sent. -->
			{#each coches.filter((id) => !visibles.some((m) => m.id === id)) as id (id)}
				<input type="hidden" name="ids" value={id} />
			{/each}

			{#if coches.length >= 2}
			<div class="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
				<div class="border border-black p-4">
					<h2 class="mb-2 text-sm font-bold uppercase">Accepter les propositions</h2>
					<p class="mb-4 text-sm text-gray-600">Lettre chaque mouvement coché sur sa proposition. Ceux qui n'en ont pas restent à lettrer.</p>
					<button type="submit" formaction="?/accepter" disabled={envoi !== null || avecProposition === 0} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
						{envoi === 'accepter' ? 'Lettrage…' : `Accepter (${avecProposition})`}
					</button>
				</div>
				<div class="border border-black p-4">
					<h2 class="mb-2 text-sm font-bold uppercase">Ranger en « Autre »</h2>
					<div class="mb-4">
						<label class={labelClass} for="libelle">À quoi correspondent-ils</label>
						<input id="libelle" name="libelle" type="text" placeholder="Frais bancaires, don en liquide…" class={inputClass} />
					</div>
					<div class="mb-4">
						<label class={labelClass} for="rubrique">Rubrique <span class="text-xs font-normal normal-case">(optionnel)</span></label>
						<select id="rubrique" name="rubrique" class={inputClass}>
							<option value="">Par défaut (autres recettes ou autres dépenses)</option>
							<optgroup label="Recettes">
								{#each RUBRIQUES_RECETTES as r (r)}<option value={r}>{RUBRIQUE_LABEL[r]}</option>{/each}
							</optgroup>
							<optgroup label="Dépenses">
								{#each RUBRIQUES_DEPENSES as r (r)}<option value={r}>{RUBRIQUE_LABEL[r]}</option>{/each}
							</optgroup>
						</select>
					</div>
					<button type="submit" formaction="?/autre" disabled={envoi !== null || coches.length === 0} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
						{envoi === 'autre' ? 'Lettrage…' : `Ranger (${coches.length})`}
					</button>
				</div>
			</div>
			{/if}
		</form>
	{/if}
</section>
