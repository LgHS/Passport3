<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { pluriel } from '$lib/compta';
	import { showToast } from '$lib/stores/toast.svelte';
	import TiersForm from '$lib/components/compta/TiersForm.svelte';
	import MouvementsLies from '$lib/components/compta/MouvementsLies.svelte';
	import CotisationStatusBlock from '$lib/components/CotisationStatusBlock.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const isOrganisation = $derived(data.tiers.nature === 'personne_morale');

	// Calendar days pinned to UTC midnight by the server — formatted in UTC, see compta/dates.ts.
	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const fmt = (d: Date | null) => (d ? dateFormat.format(d) : '—');
	// The day before, for an exclusive end (first day not covered) shown as the last day covered.
	const veille = (d: Date) => {
		const v = new Date(d.getTime());
		v.setUTCDate(v.getUTCDate() - 1);
		return v;
	};

	// Sections collapsed by default, except the one whose action just answered.
	let tiersOpen = $state(false);
	let cotisationFormOpen = $state(false);
	let lienFormOpen = $state(false);
	let abonnementFormOpen = $state(false);

	// Each form adds or edits: `id` null is a new row, otherwise the row being edited, whose values
	// fill the form. Dates are the form's own (last covered day, not the exclusive end).
	const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
	const dernierJour = (fin: Date | null) => (fin ? isoDate(veille(fin)) : '');
	const montantSaisi = (n: number) => n.toFixed(2).replace('.', ',');

	const cotisationVide = () => ({
		id: null as number | null,
		type: (data.tiers.nature === 'personne_morale' ? 'facturee' : 'libre') as 'libre' | 'facturee' | 'sponsoring',
		debut: '',
		fin: '',
		montant: '',
		sieges: 1,
		statut: 'active' as 'attendue' | 'active' | 'annulee',
		payeLe: '',
		note: '',
		deFacture: false
	});
	let cotisation = $state(cotisationVide());
	// The form sits at the bottom of its block: bring it into view when a row's « Modifier » opens it.
	async function montrer(id: string) {
		await tick();
		document.getElementById(id)?.scrollIntoView({ block: 'nearest' });
	}

	function modifierCotisation(c: PageData['cotisations'][number]) {
		cotisation = {
			id: c.id,
			type: c.type,
			debut: isoDate(c.debut),
			fin: dernierJour(c.fin),
			montant: montantSaisi(c.montant),
			sieges: c.sieges,
			statut: c.statut,
			payeLe: isoDate(c.payeLe),
			note: c.note ?? '',
			deFacture: c.factureId !== null
		};
		cotisationFormOpen = true;
		montrer('cotisation-form');
	}

	const abonnementVide = () => ({ id: null as number | null, type: 'facturee' as 'facturee' | 'sponsoring', libelle: '', prix: '', periodicite: 'annee' as 'mois' | 'annee', sieges: 1, prochaineEcheance: '' });
	let abonnement = $state(abonnementVide());
	function modifierAbonnement(a: PageData['abonnements'][number]) {
		abonnement = { id: a.id, type: a.type, libelle: a.libelle, prix: montantSaisi(a.prix), periodicite: a.periodicite, sieges: a.sieges, prochaineEcheance: isoDate(a.prochaineEcheance) };
		abonnementFormOpen = true;
		montrer('abonnement-form');
	}

	const lienVide = () => ({
		id: null as number | null,
		autreNom: '',
		depuis: data.today,
		jusqua: '',
		estEmploye: false,
		estAdministrateur: false,
		estContact: false,
		destinataireFactures: false,
		heriteAdhesion: true
	});
	let lien = $state(lienVide());
	function modifierLien(l: PageData['liens'][number]) {
		const autre = data.tiers.nature === 'personne_morale' ? l.personne : l.organisation;
		lien = {
			id: l.id,
			autreNom: autre.nature === 'personne_physique' && autre.prenom ? `${autre.prenom} ${autre.nom}` : autre.nom,
			depuis: isoDate(l.depuis),
			jusqua: dernierJour(l.jusqua),
			estEmploye: l.estEmploye,
			estAdministrateur: l.estAdministrateur,
			estContact: l.estContact,
			destinataireFactures: l.destinataireFactures,
			heriteAdhesion: l.heriteAdhesion
		};
		lienFormOpen = true;
		montrer('lien-form');
	}

	// One flag per form, for its button's "…" while it's sent (admin/settings).
	let savingCotisation = $state(false);
	let savingAbonnement = $state(false);
	let savingLien = $state(false);
	function busy(set: (v: boolean) => void) {
		return () => {
			set(true);
			return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
				await update({ reset: false });
				set(false);
			};
		};
	}

	// The small actions of the rows: the one being sent, as "<action>-<id>". A message asks for a
	// confirmation first.
	let pendingAction = $state<string | null>(null);
	function envoi(key: string, message?: string) {
		return ({ cancel }: { cancel: () => void }) => {
			if (message && !confirm(message)) {
				cancel();
				return;
			}
			pendingAction = key;
			return async ({ update }: { update: () => Promise<void> }) => {
				await update();
				pendingAction = null;
			};
		};
	}

	$effect(() => {
		if (!form) return;
		if (form.success) {
			showToast('success', form.success);
			// Saved: the form goes back to "add".
			if (form.section === 'cotisation') (cotisation = cotisationVide()), (cotisationFormOpen = false);
			if (form.section === 'abonnement') (abonnement = abonnementVide()), (abonnementFormOpen = false);
			if (form.section === 'lien') (lien = lienVide()), (lienFormOpen = false);
		}
		if (form.error) {
			showToast('error', form.error);
			if (form.section === 'tiers') tiersOpen = true;
			if (form.section === 'cotisation') cotisationFormOpen = true;
			if (form.section === 'lien') lienFormOpen = true;
			if (form.section === 'abonnement') abonnementFormOpen = true;
		}
	});

	// Initial values for the tiers form, in its field names; a failed submission's echo wins.
	const tiersValues = $derived(
		form?.section === 'tiers' && form.values
			? form.values
			: {
					nature: data.tiers.nature,
					nom: data.tiers.nom,
					prenom: data.tiers.prenom,
					email: data.tiers.email,
					telephone: data.tiers.telephone,
					adresse: data.tiers.adresse,
					codePostal: data.tiers.codePostal,
					ville: data.tiers.ville,
					pays: data.tiers.pays,
					numeroEntreprise: data.tiers.numeroEntreprise,
					iban: data.tiers.iban,
					notes: data.tiers.notes,
					estClient: data.tiers.estClient,
					estFournisseur: data.tiers.estFournisseur,
					exempteCotisation: data.tiers.exempteCotisation,
					membreDepuis: data.tiers.membreDepuis ? data.tiers.membreDepuis.toISOString().slice(0, 10) : '',
					inactif: !data.tiers.actif
				}
	);

	const TYPE_LABEL = { libre: 'Libre', facturee: 'Facturée', sponsoring: 'Sponsoring' } as const;
	const STATUT_LABEL = { attendue: 'En attente de paiement', active: 'Payée', annulee: 'Annulée' } as const;
	const STATUT_CLASS = { attendue: 'text-orange-700', active: 'text-green-700', annulee: 'text-gray-500 line-through' } as const;

	function lienRoles(l: PageData['liens'][number]): string {
		const r: string[] = [];
		if (l.estAdministrateur) r.push('administrateur');
		if (l.estEmploye) r.push('employé');
		if (l.estContact) r.push('contact');
		if (l.destinataireFactures) r.push('reçoit les factures');
		return r.join(', ') || '—';
	}

	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const h2Class = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';
	const h3Class = 'mb-4 text-sm font-bold uppercase';
	const helpClass = 'mt-1 text-xs text-gray-500';
	const smallBtn = 'text-xs font-bold uppercase underline disabled:opacity-50';
	const dangerBtn = 'text-xs font-bold text-red-700 uppercase underline disabled:opacity-50';
	const cancelBtn = 'text-sm underline';
	const pairLabel = 'font-bold uppercase';
</script>

<svelte:head>
	<title>{data.tiers.displayName} — Compta — Passport</title>
</svelte:head>

{#snippet submit(pending: boolean, idle: string, working: string)}
	<button type="submit" disabled={pending} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
		{pending ? working : idle}
	</button>
{/snippet}

{#snippet petiteAction(key: string, idle: string, working: string, danger = false)}
	<button type="submit" disabled={pendingAction !== null} class={danger ? dangerBtn : smallBtn}>
		{pendingAction === key ? working : idle}
	</button>
{/snippet}

{#snippet cotisationActions(c: PageData['cotisations'][number])}
	{#if c.statut === 'attendue'}
		<form method="POST" action="?/setCotisationStatut" use:enhance={envoi(`payee-${c.id}`)}>
			<input type="hidden" name="cotisationId" value={c.id} />
			<input type="hidden" name="statut" value="active" />
			{@render petiteAction(`payee-${c.id}`, 'Marquer payée', 'Enregistrement…')}
		</form>
	{/if}
	<button type="button" onclick={() => modifierCotisation(c)} class={smallBtn}>Modifier</button>
	{#if c.statut !== 'annulee'}
		<form
			method="POST"
			action="?/setCotisationStatut"
			use:enhance={envoi(`annulee-${c.id}`, 'Annuler cette cotisation ? Elle ne couvre plus sa période.')}
		>
			<input type="hidden" name="cotisationId" value={c.id} />
			<input type="hidden" name="statut" value="annulee" />
			{@render petiteAction(`annulee-${c.id}`, 'Annuler la cotisation', 'Annulation…', true)}
		</form>
	{/if}
	{#if !c.factureId}
		<form
			method="POST"
			action="?/deleteCotisation"
			use:enhance={envoi(`supprimer-cotisation-${c.id}`, 'Supprimer cette cotisation ? Elle disparaît de l’historique.')}
		>
			<input type="hidden" name="cotisationId" value={c.id} />
			{@render petiteAction(`supprimer-cotisation-${c.id}`, 'Supprimer', 'Suppression…', true)}
		</form>
	{/if}
{/snippet}

{#snippet abonnementActions(a: PageData['abonnements'][number])}
	<button type="button" onclick={() => modifierAbonnement(a)} class={smallBtn}>Modifier</button>
	<form method="POST" action="?/toggleAbonnement" use:enhance={envoi(`toggle-${a.id}`)}>
		<input type="hidden" name="abonnementId" value={a.id} />
		{@render petiteAction(`toggle-${a.id}`, a.actif ? 'Suspendre' : 'Réactiver', a.actif ? 'Suspension…' : 'Réactivation…')}
	</form>
	<form
		method="POST"
		action="?/deleteAbonnement"
		use:enhance={envoi(`supprimer-abonnement-${a.id}`, 'Supprimer cet abonnement ? Plus aucune facture ne sera émise pour lui.')}
	>
		<input type="hidden" name="abonnementId" value={a.id} />
		{@render petiteAction(`supprimer-abonnement-${a.id}`, 'Supprimer', 'Suppression…', true)}
	</form>
{/snippet}

{#snippet lienActions(l: PageData['liens'][number])}
	<button type="button" onclick={() => modifierLien(l)} class={smallBtn}>Modifier</button>
	<form
		method="POST"
		action="?/closeLien"
		use:enhance={envoi(
			`clore-${l.id}`,
			l.jusqua ? undefined : 'Clore ce lien ? Il prend fin aujourd’hui : la personne n’est plus couverte par la société.'
		)}
	>
		<input type="hidden" name="lienId" value={l.id} />
		{#if l.jusqua}<input type="hidden" name="reopen" value="1" />{/if}
		{@render petiteAction(`clore-${l.id}`, l.jusqua ? 'Réouvrir' : 'Clore', l.jusqua ? 'Réouverture…' : 'Clôture…')}
	</form>
	<form
		method="POST"
		action="?/deleteLien"
		use:enhance={envoi(
			`supprimer-lien-${l.id}`,
			'Supprimer ce lien ? Pour une personne qui a quitté la société, clôture-le plutôt : son historique reste expliqué.'
		)}
	>
		<input type="hidden" name="lienId" value={l.id} />
		{@render petiteAction(`supprimer-lien-${l.id}`, 'Supprimer', 'Suppression…', true)}
	</form>
{/snippet}

<section>
	<a href="/compta/tiers" class="mb-4 inline-block text-sm">← Retour aux tiers</a>
	<h1 class="mb-2 bg-black px-4 py-3 text-base font-bold text-white uppercase">{data.tiers.displayName}</h1>
	<p class="mb-6 text-sm text-gray-600">{isOrganisation ? 'Société' : 'Personne'}{data.tiers.actif ? '' : ' · inactif'}</p>

	<div class="mb-6">
		<CotisationStatusBlock
			status={data.situation.status}
			datefin={data.situation.datefin}
			finGrace={data.situation.finGrace}
			isInactive={data.situation.isInactive}
		/>
		{#if data.situation.via}
			<p class="mt-2 text-sm text-gray-600">Couvert via <span class="font-bold">{data.situation.via}</span>.</p>
		{/if}
		{#if data.sieges}
			<p class="mt-2 text-sm text-gray-600">
				Sièges : <span class="font-bold">{data.sieges.utilises} / {data.sieges.total}</span> utilisés.
			</p>
		{/if}
	</div>

	<!-- Fiche -->
	<div class="mb-6">
		<h2 class={h2Class}>Fiche</h2>
		{#if tiersOpen}
			<TiersForm action="?/update" values={tiersValues} oncancel={() => (tiersOpen = false)} />
		{:else}
			<div class="space-y-1 border border-black p-4 text-sm">
				<p class="break-words"><span class={pairLabel}>Email :</span> {data.tiers.email ?? '—'}</p>
				<p><span class={pairLabel}>Téléphone :</span> {data.tiers.telephone ?? '—'}</p>
				<p>
					<span class={pairLabel}>Adresse :</span>
					{[data.tiers.adresse, [data.tiers.codePostal, data.tiers.ville].filter(Boolean).join(' '), data.tiers.pays].filter(Boolean).join(', ') || '—'}
				</p>
				{#if isOrganisation}
					<p><span class={pairLabel}>N° BCE :</span> <span class="font-mono">{data.tiers.numeroEntreprise ?? '—'}</span></p>
				{/if}
				<p class="break-all"><span class={pairLabel}>IBAN :</span> <span class="font-mono">{data.tiers.iban ?? '—'}</span></p>
				{#if !isOrganisation}
					<p>{data.tiers.authentikPk ? 'Compte Passport lié.' : 'Aucun compte Passport lié.'}</p>
				{/if}
				{#if data.tiers.dolibarrMemberId || data.tiers.dolibarrSocId}
					<p>
						<span class={pairLabel}>Dolibarr :</span>
						{[data.tiers.dolibarrMemberId && `adhérent ${data.tiers.dolibarrMemberId}`, data.tiers.dolibarrSocId && `tiers ${data.tiers.dolibarrSocId}`]
							.filter(Boolean)
							.join(', ')}
					</p>
				{/if}
				<div class="pt-3">
					<button type="button" onclick={() => (tiersOpen = true)} class={smallBtn}>Modifier la fiche</button>
				</div>
			</div>
		{/if}
	</div>

	<!-- Cotisations -->
	<div class="mb-6">
		<h2 class={h2Class}>Cotisations</h2>
		{#if data.cotisations.length > 0}
			<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
			<div class="space-y-2 sm:hidden">
				{#each data.cotisations as c (c.id)}
					<div class="border border-black p-3 text-sm {cotisation.id === c.id ? 'bg-gray-100' : ''}">
						<p class="font-bold">{fmt(c.debut)} au {fmt(veille(c.fin))}</p>
						<p class="mt-1 text-gray-600">
							{TYPE_LABEL[c.type]} · {amountFormat.format(c.montant)}{isOrganisation ? ` · ${pluriel(c.sieges, 'siège')}` : ''}
						</p>
						{#if c.factureId}<p class="mt-1"><a href="/compta/factures/{c.factureId}">Voir la facture</a></p>{/if}
						<p class="mt-1 {STATUT_CLASS[c.statut]}">
							{STATUT_LABEL[c.statut]}{c.payeLe && c.statut === 'active' ? ` le ${fmt(c.payeLe)}` : ''}
						</p>
						<MouvementsLies mouvements={data.paiementsCotisations[c.id] ?? []} />
						{#if c.note}<p class="mt-1 text-gray-600">{c.note}</p>{/if}
						<div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">{@render cotisationActions(c)}</div>
					</div>
				{/each}
			</div>

			<div class="hidden overflow-x-auto sm:block">
				<table class="w-full border-collapse text-sm">
					<thead>
						<tr class="bg-black text-white uppercase">
							<th class="border border-black px-3 py-2 text-left">Du</th>
							<th class="border border-black px-3 py-2 text-left">Au</th>
							<th class="border border-black px-3 py-2 text-left">Type</th>
							<th class="border border-black px-3 py-2 text-right">Montant</th>
							{#if isOrganisation}<th class="border border-black px-3 py-2 text-right">Sièges</th>{/if}
							<th class="border border-black px-3 py-2 text-left">Statut</th>
							<th class="border border-black px-3 py-2 text-left">Note</th>
							<th class="border border-black px-3 py-2"><span class="sr-only">Actions</span></th>
						</tr>
					</thead>
					<tbody>
						{#each data.cotisations as c (c.id)}
							<tr class={cotisation.id === c.id ? 'bg-gray-100' : ''}>
								<td class="border border-black px-3 py-2">{fmt(c.debut)}</td>
								<td class="border border-black px-3 py-2">{fmt(veille(c.fin))}</td>
								<td class="border border-black px-3 py-2">
									{TYPE_LABEL[c.type]}
									{#if c.factureId}<a href="/compta/factures/{c.factureId}" class="block text-xs">Voir la facture</a>{/if}
								</td>
								<td class="border border-black px-3 py-2 text-right">{amountFormat.format(c.montant)}</td>
								{#if isOrganisation}<td class="border border-black px-3 py-2 text-right">{c.sieges}</td>{/if}
								<td class="border border-black px-3 py-2">
									<span class={STATUT_CLASS[c.statut]}>{STATUT_LABEL[c.statut]}{c.payeLe && c.statut === 'active' ? ` le ${fmt(c.payeLe)}` : ''}</span>
									<MouvementsLies mouvements={data.paiementsCotisations[c.id] ?? []} />
								</td>
								<td class="border border-black px-3 py-2 text-gray-600">{c.note ?? ''}</td>
								<td class="border border-black px-3 py-2">
									<div class="flex flex-wrap items-center gap-x-3 gap-y-1">{@render cotisationActions(c)}</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucune cotisation.</p>
		{/if}

		{#if cotisationFormOpen}
			<form
				id="cotisation-form"
				method="POST"
				action="?/saveCotisation"
				class="mt-4 border border-black p-4"
				use:enhance={busy((v) => (savingCotisation = v))}
			>
				{#if cotisation.id !== null}
					<input type="hidden" name="cotisationId" value={cotisation.id} />
					<h3 class={h3Class}>Modifier une cotisation</h3>
					{#if cotisation.deFacture}
						<p class="mb-4 text-sm text-gray-600">
							Elle vient d'une facture : la facture elle-même ne change pas. Pour en changer le montant, passe par une note de
							crédit.
						</p>
					{/if}
				{:else}
					<h3 class={h3Class}>Ajouter une cotisation</h3>
				{/if}
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
					<div>
						<label class={labelClass} for="type">Type</label>
						<select id="type" name="type" bind:value={cotisation.type} class={inputClass}>
							<option value="libre">Libre</option>
							<option value="facturee">Facturée</option>
							<option value="sponsoring">Sponsoring</option>
						</select>
					</div>
					<div>
						<label class={labelClass} for="montant">Montant (€)</label>
						<input id="montant" name="montant" type="text" inputmode="decimal" placeholder="0,00" required bind:value={cotisation.montant} class={inputClass} />
					</div>
					<div>
						<label class={labelClass} for="debut">Du</label>
						<input id="debut" name="debut" type="date" required bind:value={cotisation.debut} class={inputClass} />
					</div>
					<div>
						<label class={labelClass} for="fin">Au</label>
						<input id="fin" name="fin" type="date" required bind:value={cotisation.fin} aria-describedby="fin-aide" class={inputClass} />
						<p id="fin-aide" class={helpClass}>Le dernier jour couvert.</p>
					</div>
					{#if isOrganisation}
						<div>
							<label class={labelClass} for="sieges">Sièges</label>
							<input id="sieges" name="sieges" type="number" min="0" bind:value={cotisation.sieges} class={inputClass} />
						</div>
					{/if}
					<div>
						<label class={labelClass} for="statut">Statut</label>
						<select id="statut" name="statut" bind:value={cotisation.statut} class={inputClass}>
							<option value="active">Payée</option>
							<option value="attendue">En attente de paiement</option>
							{#if cotisation.id !== null}<option value="annulee">Annulée</option>{/if}
						</select>
					</div>
					<div>
						<label class={labelClass} for="payeLe">Payée le <span class="text-xs font-normal normal-case">(optionnel)</span></label>
						<input id="payeLe" name="payeLe" type="date" bind:value={cotisation.payeLe} class={inputClass} />
					</div>
					<div class="md:col-span-2">
						<label class={labelClass} for="note">Note <span class="text-xs font-normal normal-case">(optionnel)</span></label>
						<input id="note" name="note" type="text" bind:value={cotisation.note} class={inputClass} />
					</div>
				</div>
				<div class="mt-4 flex flex-wrap items-center gap-4">
					{#if cotisation.id === null}
						{@render submit(savingCotisation, 'Ajouter', 'Ajout…')}
					{:else}
						{@render submit(savingCotisation, 'Enregistrer', 'Enregistrement…')}
					{/if}
					<button type="button" onclick={() => ((cotisation = cotisationVide()), (cotisationFormOpen = false))} class={cancelBtn}>Annuler</button>
				</div>
			</form>
		{:else}
			<div class="mt-4">
				<button type="button" onclick={() => ((cotisation = cotisationVide()), (cotisationFormOpen = true))} class={smallBtn}>
					Ajouter une cotisation
				</button>
			</div>
		{/if}
	</div>

	<!-- Factures et notes de frais: each document's page lists the movements that paid it. -->
	<div class="mb-6">
		<h2 class={h2Class}>Factures et notes de frais</h2>
		{#if data.documents.length > 0}
			<ul class="space-y-1 border border-black p-4 text-sm">
				{#each data.documents as d (d.cle)}
					<li>
						{fmt(d.date)} : <a href={d.href}>{d.libelle}</a>, {amountFormat.format(d.montant)}
						<span class="text-gray-500">({d.statut})</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucune facture ni note de frais.</p>
		{/if}
	</div>

	<!-- Abonnement (organisations) -->
	{#if isOrganisation}
		<div class="mb-6">
			<h2 class={h2Class}>Abonnement</h2>
			{#if data.abonnements.length > 0}
				<div class="space-y-2 sm:hidden">
					{#each data.abonnements as a (a.id)}
						<div class="border border-black p-3 text-sm {a.actif ? '' : 'text-gray-500'} {abonnement.id === a.id ? 'bg-gray-100' : ''}">
							<p class="font-bold">{a.libelle}{a.actif ? '' : ' (suspendu)'}</p>
							<p class="mt-1 text-gray-600">
								{a.type === 'sponsoring' ? 'Sponsoring' : 'Adhésion'} · {amountFormat.format(a.prix)} · {a.periodicite === 'mois' ? 'Mensuelle' : 'Annuelle'}
							</p>
							<p class="mt-1"><span class={pairLabel}>Sièges :</span> {a.sieges}</p>
							<p class="mt-1"><span class={pairLabel}>Prochaine échéance :</span> {fmt(a.prochaineEcheance)}</p>
							<div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">{@render abonnementActions(a)}</div>
						</div>
					{/each}
				</div>

				<div class="hidden overflow-x-auto sm:block">
					<table class="w-full border-collapse text-sm">
						<thead>
							<tr class="bg-black text-white uppercase">
								<th class="border border-black px-3 py-2 text-left">Libellé</th>
								<th class="border border-black px-3 py-2 text-left">Type</th>
								<th class="border border-black px-3 py-2 text-right">Prix</th>
								<th class="border border-black px-3 py-2 text-left">Périodicité</th>
								<th class="border border-black px-3 py-2 text-right">Sièges</th>
								<th class="border border-black px-3 py-2 text-left">Prochaine échéance</th>
								<th class="border border-black px-3 py-2"><span class="sr-only">Actions</span></th>
							</tr>
						</thead>
						<tbody>
							{#each data.abonnements as a (a.id)}
								<tr class="{a.actif ? '' : 'text-gray-500'} {abonnement.id === a.id ? 'bg-gray-100' : ''}">
									<td class="border border-black px-3 py-2">{a.libelle}{a.actif ? '' : ' (suspendu)'}</td>
									<td class="border border-black px-3 py-2">{a.type === 'sponsoring' ? 'Sponsoring' : 'Adhésion'}</td>
									<td class="border border-black px-3 py-2 text-right">{amountFormat.format(a.prix)}</td>
									<td class="border border-black px-3 py-2">{a.periodicite === 'mois' ? 'Mensuelle' : 'Annuelle'}</td>
									<td class="border border-black px-3 py-2 text-right">{a.sieges}</td>
									<td class="border border-black px-3 py-2">{fmt(a.prochaineEcheance)}</td>
									<td class="border border-black px-3 py-2">
										<div class="flex flex-wrap items-center gap-x-3 gap-y-1">{@render abonnementActions(a)}</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<p class="mt-2 text-xs text-gray-500">
					À chaque échéance, la facture de la période est émise automatiquement (et envoyée, si une boîte Gmail est connectée).
				</p>
			{:else}
				<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucun abonnement.</p>
			{/if}

			{#if abonnementFormOpen}
				<form
					id="abonnement-form"
					method="POST"
					action="?/saveAbonnement"
					class="mt-4 border border-black p-4"
					use:enhance={busy((v) => (savingAbonnement = v))}
				>
					{#if abonnement.id !== null}
						<input type="hidden" name="abonnementId" value={abonnement.id} />
						<h3 class={h3Class}>Modifier un abonnement</h3>
						<p class="mb-4 text-sm text-gray-600">Les factures déjà émises ne changent pas : la modification vaut pour les prochaines.</p>
					{:else}
						<h3 class={h3Class}>Ajouter un abonnement</h3>
					{/if}
					<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
						<div class="md:col-span-2">
							<label class={labelClass} for="libelle">Libellé</label>
							<input
								id="libelle"
								name="libelle"
								type="text"
								required
								placeholder="Affiliation Hackerspace 12 mois"
								bind:value={abonnement.libelle}
								aria-describedby="libelle-aide"
								class={inputClass}
							/>
							<p id="libelle-aide" class={helpClass}>Il devient la ligne de chaque facture.</p>
						</div>
						<div>
							<label class={labelClass} for="abo-type">Type</label>
							<select id="abo-type" name="type" bind:value={abonnement.type} class={inputClass}>
								<option value="facturee">Adhésion (société adhérente)</option>
								<option value="sponsoring">Sponsoring</option>
							</select>
						</div>
						<div>
							<label class={labelClass} for="prix">Prix par période (€)</label>
							<input id="prix" name="prix" type="text" inputmode="decimal" required bind:value={abonnement.prix} class={inputClass} />
						</div>
						<div>
							<label class={labelClass} for="periodicite">Périodicité</label>
							<select id="periodicite" name="periodicite" bind:value={abonnement.periodicite} class={inputClass}>
								<option value="annee">Annuelle</option>
								<option value="mois">Mensuelle</option>
							</select>
						</div>
						<div>
							<label class={labelClass} for="abo-sieges">Sièges par période</label>
							<input id="abo-sieges" name="sieges" type="number" min="0" bind:value={abonnement.sieges} class={inputClass} />
						</div>
						<div>
							<label class={labelClass} for="prochaineEcheance">Prochaine échéance à facturer</label>
							<input id="prochaineEcheance" name="prochaineEcheance" type="date" required bind:value={abonnement.prochaineEcheance} class={inputClass} />
						</div>
					</div>
					<div class="mt-4 flex flex-wrap items-center gap-4">
						{#if abonnement.id === null}
							{@render submit(savingAbonnement, 'Créer', 'Création…')}
						{:else}
							{@render submit(savingAbonnement, 'Enregistrer', 'Enregistrement…')}
						{/if}
						<button type="button" onclick={() => ((abonnement = abonnementVide()), (abonnementFormOpen = false))} class={cancelBtn}>Annuler</button>
					</div>
				</form>
			{:else}
				<div class="mt-4">
					<button type="button" onclick={() => ((abonnement = abonnementVide()), (abonnementFormOpen = true))} class={smallBtn}>
						Ajouter un abonnement
					</button>
				</div>
			{/if}
		</div>
	{/if}

	<!-- Liens -->
	<div class="mb-6">
		<h2 class={h2Class}>{isOrganisation ? 'Personnes liées' : 'Sociétés liées'}</h2>
		{#if data.liens.length > 0}
			<div class="space-y-2 sm:hidden">
				{#each data.liens as l (l.id)}
					{@const autre = isOrganisation ? l.personne : l.organisation}
					<div class="border border-black p-3 text-sm {l.jusqua ? 'text-gray-500' : ''} {lien.id === l.id ? 'bg-gray-100' : ''}">
						<p>
							<a href="/compta/tiers/{autre.id}" class="font-bold">
								{autre.nature === 'personne_physique' && autre.prenom ? `${autre.prenom} ${autre.nom}` : autre.nom}
							</a>
						</p>
						<p class="mt-1 text-gray-600">{lienRoles(l)}</p>
						{#if l.heriteAdhesion}
							<p class="mt-1"><span class="inline-flex border border-black px-2 py-0.5 text-xs font-bold uppercase">Membre via la société</span></p>
						{/if}
						<p class="mt-1"><span class={pairLabel}>Depuis :</span> {fmt(l.depuis)}</p>
						{#if l.jusqua}<p class="mt-1"><span class={pairLabel}>Jusqu'au :</span> {fmt(veille(l.jusqua))}</p>{/if}
						<div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">{@render lienActions(l)}</div>
					</div>
				{/each}
			</div>

			<div class="hidden overflow-x-auto sm:block">
				<table class="w-full border-collapse text-sm">
					<thead>
						<tr class="bg-black text-white uppercase">
							<th class="border border-black px-3 py-2 text-left">{isOrganisation ? 'Personne' : 'Société'}</th>
							<th class="border border-black px-3 py-2 text-left">Rôles</th>
							<th class="border border-black px-3 py-2 text-left">Siège</th>
							<th class="border border-black px-3 py-2 text-left">Depuis</th>
							<th class="border border-black px-3 py-2 text-left">Jusqu'au</th>
							<th class="border border-black px-3 py-2"><span class="sr-only">Actions</span></th>
						</tr>
					</thead>
					<tbody>
						{#each data.liens as l (l.id)}
							{@const autre = isOrganisation ? l.personne : l.organisation}
							<tr class="{l.jusqua ? 'text-gray-500' : ''} {lien.id === l.id ? 'bg-gray-100' : ''}">
								<td class="border border-black px-3 py-2">
									<a href="/compta/tiers/{autre.id}" class="font-bold">
										{autre.nature === 'personne_physique' && autre.prenom ? `${autre.prenom} ${autre.nom}` : autre.nom}
									</a>
								</td>
								<td class="border border-black px-3 py-2">{lienRoles(l)}</td>
								<td class="border border-black px-3 py-2">{l.heriteAdhesion ? 'Oui' : 'Non'}</td>
								<td class="border border-black px-3 py-2">{fmt(l.depuis)}</td>
								<td class="border border-black px-3 py-2">{l.jusqua ? fmt(veille(l.jusqua)) : '—'}</td>
								<td class="border border-black px-3 py-2">
									<div class="flex flex-wrap items-center gap-x-3 gap-y-1">{@render lienActions(l)}</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<p class="mt-2 text-xs text-gray-500">Siège : la personne est membre via la société et occupe un siège de sa cotisation.</p>
		{:else}
			<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucun lien.</p>
		{/if}

		{#if lienFormOpen}
			<form
				id="lien-form"
				method="POST"
				action="?/saveLien"
				class="mt-4 border border-black p-4"
				use:enhance={busy((v) => (savingLien = v))}
			>
				{#if lien.id !== null}
					<input type="hidden" name="lienId" value={lien.id} />
					<h3 class={h3Class}>Modifier un lien</h3>
				{:else}
					<h3 class={h3Class}>{isOrganisation ? 'Lier une personne' : 'Lier une société'}</h3>
				{/if}
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
					<div class="md:col-span-2">
						{#if lien.id !== null}
							<label class={labelClass} for="autreNom">{isOrganisation ? 'Personne' : 'Société'}</label>
							<input id="autreNom" type="text" readonly value={lien.autreNom} class="{inputClass} bg-gray-100" />
						{:else}
							<label class={labelClass} for="autreId">{isOrganisation ? 'Personne' : 'Société'}</label>
							<select id="autreId" name="autreId" required class={inputClass}>
								<option value="">—</option>
								{#each data.candidats as c (c.id)}
									<option value={c.id}>{c.nom}</option>
								{/each}
							</select>
						{/if}
					</div>
					<div>
						<label class={labelClass} for="depuis">Depuis</label>
						<input id="depuis" name="depuis" type="date" bind:value={lien.depuis} class={inputClass} />
					</div>
					<div>
						<label class={labelClass} for="jusqua">Jusqu'au <span class="text-xs font-normal normal-case">(optionnel)</span></label>
						<input id="jusqua" name="jusqua" type="date" bind:value={lien.jusqua} aria-describedby="jusqua-aide" class={inputClass} />
						<p id="jusqua-aide" class={helpClass}>Le dernier jour du lien. Vide : le lien est en cours.</p>
					</div>
				</div>
				<fieldset class="mt-4">
					<legend class={labelClass}>Rôles</legend>
					<div class="flex flex-wrap gap-4">
						<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="estEmploye" bind:checked={lien.estEmploye} /> Employé</label>
						<label class="flex items-center gap-2 text-sm">
							<input type="checkbox" name="estAdministrateur" bind:checked={lien.estAdministrateur} /> Administrateur
						</label>
						<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="estContact" bind:checked={lien.estContact} /> Contact</label>
						<label class="flex items-center gap-2 text-sm">
							<input type="checkbox" name="destinataireFactures" bind:checked={lien.destinataireFactures} /> Reçoit les factures
						</label>
						<label class="flex items-center gap-2 text-sm">
							<input type="checkbox" name="heriteAdhesion" bind:checked={lien.heriteAdhesion} /> Membre via la société
						</label>
					</div>
					<p class={helpClass}>Administrateur : preneur de décision, voit la société et ses factures dans Passport.</p>
					<p class={helpClass}>Membre via la société : occupe un siège de la cotisation de la société.</p>
				</fieldset>
				<div class="mt-4 flex flex-wrap items-center gap-4">
					{#if lien.id === null}
						{@render submit(savingLien, 'Ajouter', 'Ajout…')}
					{:else}
						{@render submit(savingLien, 'Enregistrer', 'Enregistrement…')}
					{/if}
					<button type="button" onclick={() => ((lien = lienVide()), (lienFormOpen = false))} class={cancelBtn}>Annuler</button>
				</div>
			</form>
		{:else}
			<div class="mt-4">
				<button type="button" onclick={() => ((lien = lienVide()), (lienFormOpen = true))} class={smallBtn}>
					{isOrganisation ? 'Lier une personne' : 'Lier une société'}
				</button>
			</div>
		{/if}
	</div>
</section>
