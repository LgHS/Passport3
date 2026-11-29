<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import TiersForm from '$lib/components/compta/TiersForm.svelte';
	import CotisationStatusBlock from '$lib/components/CotisationStatusBlock.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const isOrganisation = $derived(data.tiers.nature === 'personne_morale');

	// Calendar days pinned to UTC midnight by the server — formatted in UTC, see compta/dates.ts.
	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const fmt = (d: Date | null) => (d ? dateFormat.format(d) : '—');
	// The reader's own calendar day for a form default — toISOString() would say yesterday between
	// midnight and 2am in Brussels.
	const today = new Date().toLocaleDateString('en-CA');

	// Sections collapsed by default, except the one whose action just answered.
	let tiersOpen = $state(false);
	let cotisationFormOpen = $state(false);
	let lienFormOpen = $state(false);
	let abonnementFormOpen = $state(false);

	// Each form adds or corrects: `id` null is a new row, otherwise the row being corrected, whose
	// values fill the form. Dates are the form's own (last covered day, not the exclusive end).
	const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
	const dernierJour = (fin: Date | null) => (fin ? isoDate(new Date(fin.getTime() - 86_400_000)) : '');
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
	function corrigerCotisation(c: PageData['cotisations'][number]) {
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
	}

	const abonnementVide = () => ({ id: null as number | null, type: 'facturee' as 'facturee' | 'sponsoring', libelle: '', prix: '', periodicite: 'annee' as 'mois' | 'annee', sieges: 1, prochaineEcheance: '' });
	let abonnement = $state(abonnementVide());
	function corrigerAbonnement(a: PageData['abonnements'][number]) {
		abonnement = { id: a.id, type: a.type, libelle: a.libelle, prix: montantSaisi(a.prix), periodicite: a.periodicite, sieges: a.sieges, prochaineEcheance: isoDate(a.prochaineEcheance) };
		abonnementFormOpen = true;
	}

	const lienVide = () => ({
		id: null as number | null,
		autreNom: '',
		depuis: today,
		jusqua: '',
		estEmploye: false,
		estAdministrateur: false,
		estContact: false,
		destinataireFactures: false,
		heriteAdhesion: true
	});
	let lien = $state(lienVide());
	function corrigerLien(l: PageData['liens'][number]) {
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
	}

	function confirmer(message: string) {
		return ({ cancel }: { cancel: () => void }) => {
			if (!confirm(message)) cancel();
			return async ({ update }: { update: () => Promise<void> }) => update();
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
	const h2Class = 'flex flex-wrap items-center justify-between gap-2 bg-black px-4 py-3 text-base font-bold text-white uppercase';
	const smallBtn = 'text-xs font-bold uppercase underline disabled:opacity-50';
	const dangerBtn = 'text-xs font-bold text-red-700 uppercase underline disabled:opacity-50';
	const cancelBtn = 'text-sm underline';
	const pairLabel = 'text-xs font-bold text-gray-600 uppercase';
</script>

<svelte:head>
	<title>{data.tiers.displayName} — Compta — Passport</title>
</svelte:head>

{#snippet cotisationActions(c: PageData['cotisations'][number])}
	{#if c.statut === 'attendue'}
		<form method="POST" action="?/setCotisationStatut" use:enhance>
			<input type="hidden" name="cotisationId" value={c.id} />
			<input type="hidden" name="statut" value="active" />
			<button type="submit" class={smallBtn}>Marquer payée</button>
		</form>
	{/if}
	<button type="button" onclick={() => corrigerCotisation(c)} class={smallBtn}>Corriger</button>
	{#if c.statut !== 'annulee'}
		<form method="POST" action="?/setCotisationStatut" use:enhance>
			<input type="hidden" name="cotisationId" value={c.id} />
			<input type="hidden" name="statut" value="annulee" />
			<button type="submit" class={smallBtn}>Annuler la cotisation</button>
		</form>
	{/if}
	{#if !c.factureId}
		<form method="POST" action="?/deleteCotisation" use:enhance={confirmer('Supprimer cette cotisation ? Elle disparaît de l’historique.')}>
			<input type="hidden" name="cotisationId" value={c.id} />
			<button type="submit" class={dangerBtn}>Supprimer</button>
		</form>
	{/if}
{/snippet}

{#snippet abonnementActions(a: PageData['abonnements'][number])}
	<button type="button" onclick={() => corrigerAbonnement(a)} class={smallBtn}>Corriger</button>
	<form method="POST" action="?/toggleAbonnement" use:enhance>
		<input type="hidden" name="abonnementId" value={a.id} />
		<button type="submit" class={smallBtn}>{a.actif ? 'Suspendre' : 'Réactiver'}</button>
	</form>
	<form method="POST" action="?/deleteAbonnement" use:enhance={confirmer('Supprimer cet abonnement ?')}>
		<input type="hidden" name="abonnementId" value={a.id} />
		<button type="submit" class={dangerBtn}>Supprimer</button>
	</form>
{/snippet}

{#snippet lienActions(l: PageData['liens'][number])}
	<button type="button" onclick={() => corrigerLien(l)} class={smallBtn}>Corriger</button>
	<form method="POST" action="?/closeLien" use:enhance>
		<input type="hidden" name="lienId" value={l.id} />
		{#if l.jusqua}<input type="hidden" name="reopen" value="1" />{/if}
		<button type="submit" class={smallBtn}>{l.jusqua ? 'Réouvrir' : 'Clore'}</button>
	</form>
	<form method="POST" action="?/deleteLien" use:enhance={confirmer('Supprimer ce lien ? Pour une personne qui a quitté la société, clôture-le plutôt : son historique reste expliqué.')}>
		<input type="hidden" name="lienId" value={l.id} />
		<button type="submit" class={dangerBtn}>Supprimer</button>
	</form>
{/snippet}

<section>
	<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">
			{data.tiers.displayName}
			<span class="ml-2 text-xs font-normal opacity-70">{isOrganisation ? 'Société' : 'Personne'}{data.tiers.actif ? '' : ' · inactif'}</span>
		</h1>
		<a href="/compta/tiers" class="text-sm">← Tous les tiers</a>
	</div>

	<div class="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
		<div>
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
		<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border border-black p-4 text-sm">
			<dt class="font-bold uppercase">Email</dt><dd class="break-words">{data.tiers.email ?? '—'}</dd>
			<dt class="font-bold uppercase">Téléphone</dt><dd>{data.tiers.telephone ?? '—'}</dd>
			<dt class="font-bold uppercase">Adresse</dt>
			<dd>{[data.tiers.adresse, [data.tiers.codePostal, data.tiers.ville].filter(Boolean).join(' '), data.tiers.pays].filter(Boolean).join(', ') || '—'}</dd>
			{#if isOrganisation}
				<dt class="font-bold uppercase">N° BCE</dt><dd class="font-mono">{data.tiers.numeroEntreprise ?? '—'}</dd>
			{/if}
			<dt class="font-bold uppercase">IBAN</dt><dd class="font-mono break-all">{data.tiers.iban ?? '—'}</dd>
			{#if !isOrganisation}
				<dt class="font-bold uppercase">Compte</dt>
				<dd>{data.tiers.authentikPk ? `Authentik #${data.tiers.authentikPk}` : 'Aucun compte Passport lié'}</dd>
			{/if}
			{#if data.tiers.dolibarrMemberId || data.tiers.dolibarrSocId}
				<dt class="font-bold uppercase">Dolibarr</dt>
				<dd class="text-gray-500">
					{[data.tiers.dolibarrMemberId && `adhérent ${data.tiers.dolibarrMemberId}`, data.tiers.dolibarrSocId && `tiers ${data.tiers.dolibarrSocId}`].filter(Boolean).join(', ')}
				</dd>
			{/if}
		</dl>
	</div>

	<!-- Fiche -->
	<div class="mb-6">
		<h2 class="{h2Class} {tiersOpen ? 'mb-4' : ''}">
			Fiche
			<button
				type="button"
				onclick={() => (tiersOpen = !tiersOpen)}
				aria-expanded={tiersOpen}
				class="text-xs font-bold uppercase underline"
			>
				{tiersOpen ? 'Fermer' : 'Modifier'}
			</button>
		</h2>
		{#if tiersOpen}
			<TiersForm action="?/update" values={tiersValues} />
		{/if}
	</div>

	<!-- Cotisations -->
	<div class="mb-6">
		<h2 class="{h2Class} mb-4">
			Cotisations
			<button
				type="button"
				onclick={() => {
					cotisationFormOpen = !cotisationFormOpen || cotisation.id !== null;
					cotisation = cotisationVide();
				}}
				aria-expanded={cotisationFormOpen && cotisation.id === null}
				class="text-xs font-bold uppercase underline"
			>
				{cotisationFormOpen && cotisation.id === null ? 'Fermer' : 'Ajouter'}
			</button>
		</h2>
		{#if cotisationFormOpen}
			<form method="POST" action="?/saveCotisation" class="mb-4 grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-3" use:enhance={() => async ({ update }) => update({ reset: false })}>
				{#if cotisation.id !== null}
					<input type="hidden" name="cotisationId" value={cotisation.id} />
					<p class="text-sm font-bold md:col-span-3">
						Correction d'une cotisation
						{#if cotisation.deFacture}
							<span class="block font-normal text-gray-600">
								Elle vient d'une facture : la facture elle-même ne change pas. Pour en changer le montant, passe par une note
								de crédit.
							</span>
						{/if}
					</p>
				{/if}
				<div>
					<label class={labelClass} for="type">Type</label>
					<select id="type" name="type" bind:value={cotisation.type} class={inputClass}>
						<option value="libre">Libre</option>
						<option value="facturee">Facturée</option>
						<option value="sponsoring">Sponsoring</option>
					</select>
				</div>
				<div>
					<label class={labelClass} for="debut">Du</label>
					<input id="debut" name="debut" type="date" required bind:value={cotisation.debut} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="fin">Au <span class="text-xs font-normal normal-case">(dernier jour couvert)</span></label>
					<input id="fin" name="fin" type="date" required bind:value={cotisation.fin} class={inputClass} />
				</div>
				<div>
					<label class={labelClass} for="montant">Montant (€)</label>
					<input id="montant" name="montant" type="text" inputmode="decimal" placeholder="0,00" required bind:value={cotisation.montant} class={inputClass} />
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
				<div class="flex flex-wrap items-center gap-4 md:col-span-3">
					<button type="submit" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">{cotisation.id === null ? 'Ajouter' : 'Enregistrer la correction'}</button>
					{#if cotisation.id !== null}
						<button type="button" onclick={() => ((cotisation = cotisationVide()), (cotisationFormOpen = false))} class={cancelBtn}>Annuler</button>
					{/if}
				</div>
			</form>
		{/if}
		{#if data.cotisations.length > 0}
			<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
			<div class="space-y-2 sm:hidden">
				{#each data.cotisations as c (c.id)}
					<div class="border border-black p-3 text-sm {cotisation.id === c.id ? 'bg-gray-100' : ''}">
						<p class="font-bold">{fmt(c.debut)} au {fmt(new Date(c.fin.getTime() - 86_400_000))}</p>
						<p class="mt-1 text-gray-600">
							{TYPE_LABEL[c.type]} · {amountFormat.format(c.montant)}{isOrganisation ? ` · ${c.sieges} sièges` : ''}
						</p>
						{#if c.factureId}<p class="mt-1"><a href="/compta/factures/{c.factureId}">facture</a></p>{/if}
						<p class="mt-1 {STATUT_CLASS[c.statut]}">
							{STATUT_LABEL[c.statut]}{c.payeLe && c.statut === 'active' ? ` le ${fmt(c.payeLe)}` : ''}
						</p>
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
								<td class="border border-black px-3 py-2">{fmt(new Date(c.fin.getTime() - 86_400_000))}</td>
								<td class="border border-black px-3 py-2">
									{TYPE_LABEL[c.type]}
									{#if c.factureId}<a href="/compta/factures/{c.factureId}" class="block text-xs">facture</a>{/if}
								</td>
								<td class="border border-black px-3 py-2 text-right">{amountFormat.format(c.montant)}</td>
								{#if isOrganisation}<td class="border border-black px-3 py-2 text-right">{c.sieges}</td>{/if}
								<td class="border border-black px-3 py-2 {STATUT_CLASS[c.statut]}">
									{STATUT_LABEL[c.statut]}{c.payeLe && c.statut === 'active' ? ` le ${fmt(c.payeLe)}` : ''}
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
	</div>

	<!-- Abonnement (organisations) -->
	{#if isOrganisation}
		<div class="mb-6">
			<h2 class="{h2Class} mb-4">
				Abonnement
				<button
					type="button"
					onclick={() => {
						abonnementFormOpen = !abonnementFormOpen || abonnement.id !== null;
						abonnement = abonnementVide();
					}}
					aria-expanded={abonnementFormOpen && abonnement.id === null}
					class="text-xs font-bold uppercase underline"
				>
					{abonnementFormOpen && abonnement.id === null ? 'Fermer' : 'Ajouter'}
				</button>
			</h2>
			{#if abonnementFormOpen}
				<form method="POST" action="?/saveAbonnement" class="mb-4 grid grid-cols-1 gap-4 border border-black p-4 md:grid-cols-3" use:enhance={() => async ({ update }) => update({ reset: false })}>
					{#if abonnement.id !== null}
						<input type="hidden" name="abonnementId" value={abonnement.id} />
						<p class="text-sm font-bold md:col-span-3">
							Correction d'un abonnement
							<span class="block font-normal text-gray-600">Les factures déjà émises ne changent pas : la correction vaut pour les prochaines.</span>
						</p>
					{/if}
					<div class="md:col-span-3">
						<label class={labelClass} for="libelle">Libellé <span class="text-xs font-normal normal-case">(ligne de facture)</span></label>
						<input id="libelle" name="libelle" type="text" required placeholder="Affiliation Hackerspace 12 mois" bind:value={abonnement.libelle} class={inputClass} />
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
					<div class="flex flex-wrap items-center gap-4 md:col-span-3">
						<button type="submit" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">{abonnement.id === null ? 'Créer' : 'Enregistrer la correction'}</button>
						{#if abonnement.id !== null}
							<button type="button" onclick={() => ((abonnement = abonnementVide()), (abonnementFormOpen = false))} class={cancelBtn}>Annuler</button>
						{/if}
					</div>
				</form>
			{/if}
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
		</div>
	{/if}

	<!-- Liens -->
	<div class="mb-6">
		<h2 class="{h2Class} mb-4">
			{isOrganisation ? 'Personnes liées' : 'Sociétés liées'}
			<button
				type="button"
				onclick={() => {
					lienFormOpen = !lienFormOpen || lien.id !== null;
					lien = lienVide();
				}}
				aria-expanded={lienFormOpen && lien.id === null}
				class="text-xs font-bold uppercase underline"
			>
				{lienFormOpen && lien.id === null ? 'Fermer' : 'Ajouter'}
			</button>
		</h2>
		{#if lienFormOpen}
			<form method="POST" action="?/saveLien" class="mb-4 border border-black p-4" use:enhance={() => async ({ update }) => update({ reset: false })}>
				{#if lien.id !== null}<input type="hidden" name="lienId" value={lien.id} />{/if}
				<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
					<div>
						<label class={labelClass} for="autreId">{isOrganisation ? 'Personne' : 'Société'}</label>
						{#if lien.id !== null}
							<p id="autreId" class="border border-black bg-gray-100 px-3 py-2 text-sm">{lien.autreNom}</p>
						{:else}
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
						<label class={labelClass} for="jusqua">Jusqu'au <span class="text-xs font-normal normal-case">(dernier jour, vide = en cours)</span></label>
						<input id="jusqua" name="jusqua" type="date" bind:value={lien.jusqua} class={inputClass} />
					</div>
				</div>
				<div class="mt-4 flex flex-wrap gap-4">
					<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="estEmploye" bind:checked={lien.estEmploye} /> Employé·e</label>
					<label class="flex items-center gap-2 text-sm" title="Preneur de décision : voit la société et ses factures dans Passport">
						<input type="checkbox" name="estAdministrateur" bind:checked={lien.estAdministrateur} /> Administrateur
					</label>
					<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="estContact" bind:checked={lien.estContact} /> Contact</label>
					<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="destinataireFactures" bind:checked={lien.destinataireFactures} /> Reçoit les factures</label>
					<label class="flex items-center gap-2 text-sm" title="Consomme un siège de la cotisation de la société">
						<input type="checkbox" name="heriteAdhesion" bind:checked={lien.heriteAdhesion} /> Membre via la société
					</label>
				</div>
				<div class="mt-4 flex flex-wrap items-center gap-4">
					<button type="submit" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">{lien.id === null ? 'Lier' : 'Enregistrer la correction'}</button>
					{#if lien.id !== null}
						<button type="button" onclick={() => ((lien = lienVide()), (lienFormOpen = false))} class={cancelBtn}>Annuler</button>
					{/if}
				</div>
			</form>
		{/if}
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
						{#if l.heriteAdhesion}<p class="mt-1 text-xs font-bold uppercase">Membre via la société</p>{/if}
						<p class="mt-1">
							<span class={pairLabel}>Depuis :</span> {fmt(l.depuis)}
							{#if l.jusqua}<span class="ml-2 {pairLabel}">Jusqu'au :</span> {fmt(new Date(l.jusqua.getTime() - 86_400_000))}{/if}
						</p>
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
							<th class="border border-black px-3 py-2 text-center">Siège</th>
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
								<td
									class="border border-black px-3 py-2 text-center"
									title={l.heriteAdhesion ? 'Membre via la société' : 'Pas membre via la société'}
								>
									<span aria-hidden="true">{l.heriteAdhesion ? '✓' : '—'}</span>
									<span class="sr-only">{l.heriteAdhesion ? 'Membre via la société' : 'Pas membre via la société'}</span>
								</td>
								<td class="border border-black px-3 py-2">{fmt(l.depuis)}</td>
								<td class="border border-black px-3 py-2">{l.jusqua ? fmt(new Date(l.jusqua.getTime() - 86_400_000)) : '—'}</td>
								<td class="border border-black px-3 py-2">
									<div class="flex flex-wrap items-center gap-x-3 gap-y-1">{@render lienActions(l)}</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucun lien.</p>
		{/if}
	</div>
</section>
