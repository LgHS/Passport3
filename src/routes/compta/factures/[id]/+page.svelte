<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { showToast } from '$lib/stores/toast.svelte';
	import FactureForm from '$lib/components/compta/FactureForm.svelte';
	import { FACTURE_JOURNAL_LABEL, FACTURE_STATUT_CLASS, factureStatutLabel, pluriel } from '$lib/compta';
	import { RUBRIQUE_LABEL, RUBRIQUES_DEPENSES, RUBRIQUES_RECETTES, type Rubrique } from '$lib/rubriques';
	import { categoriesPour } from '$lib/categories';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const f = $derived(data.facture);
	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const quantityFormat = new Intl.NumberFormat('fr-BE', { maximumFractionDigits: 3 });
	const fmt = (d: Date | null) => (d ? dateFormat.format(d) : '—');
	// Calendar days are pinned to midnight UTC (see $lib/server/compta/dates.ts), so their UTC
	// reading is the day itself.
	const iso = (d: Date) => d.toISOString().slice(0, 10);
	// A cotisation's end is exclusive: the form and the page show its last covered day.
	function veille(d: Date): Date {
		const v = new Date(d.getTime());
		v.setUTCDate(v.getUTCDate() - 1);
		return v;
	}

	// Correcting a received invoice after it was registered.
	let correcting = $state(false);
	$effect(() => {
		if (form?.success) {
			showToast('success', form.success);
			correcting = false;
		} else if (form?.error) showToast('error', form.error);
	});
	const rubriques = $derived(f.sens === 'emise' ? RUBRIQUES_RECETTES : RUBRIQUES_DEPENSES);
	const dateTimeFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Brussels' });

	const VIA: Record<string, string> = {
		saisie: 'saisie à la main',
		ubl: 'import d’un UBL',
		doccle: 'reçue par Doccle',
		abonnement: 'par un abonnement',
		dolibarr: 'reprise de Dolibarr',
		note_de_credit: 'note de crédit',
		membre: 'par le membre'
	};

	// One line of context per journal entry, from what the server kept with it.
	function precision(e: PageData['journal'][number]): string {
		const d = (e.details ?? {}) as Record<string, unknown>;
		const avant = (d.before ?? null) as Record<string, unknown> | null;
		const apres = (d.after ?? null) as Record<string, unknown> | null;
		const parts: string[] = [];
		if (e.action === 'annulee' && d.via === 'note_de_credit' && d.numero) parts.push(`par la note de crédit ${d.numero}`);
		else if (typeof d.via === 'string' && VIA[d.via]) parts.push(VIA[d.via]);
		if (e.action === 'creee' && d.via === 'note_de_credit' && d.numero) parts.push(`annule ${d.numero}`);
		const numero = apres?.numero ?? (e.action === 'validee' ? d.numero : null);
		if (e.action === 'validee' && numero) parts.push(`n° ${numero}`);
		if (Array.isArray(d.to)) parts.push(`à ${d.to.join(', ')}`);
		else if (typeof d.to === 'string') parts.push(`à ${d.to}`);
		if (e.action === 'rappel' && typeof d.niveau === 'number') parts.unshift(`n° ${d.niveau}`);
		if ((e.action === 'lettree' || e.action === 'delettree') && typeof d.montant === 'number') {
			parts.push(amountFormat.format(d.montant));
			if (d.soldee) parts.push('facture soldée');
		}
		if (e.action === 'rubrique' && apres) {
			const r = apres.rubrique as string;
			parts.push(RUBRIQUE_LABEL[r as Rubrique] ?? r);
		} else if ((e.action === 'modifiee' || e.action === 'corrigee') && avant && apres) {
			// Which fields changed; the values themselves are in the audit's diff.
			const champs = Object.keys(apres).filter((k) => String(avant[k]) !== String(apres[k]));
			if (champs.length > 0) parts.push(`modifié : ${champs.join(', ')}`);
			if (typeof avant.total === 'number' && typeof apres.total === 'number' && avant.total !== apres.total) {
				parts.push(`${amountFormat.format(avant.total)} → ${amountFormat.format(apres.total)}`);
			}
		}
		return parts.join(' · ');
	}

	// Draft edit form: a failed submission's echo wins over the stored draft.
	const values = $derived(
		form?.values ?? {
			sens: f.sens,
			tiersId: String(f.tiersId),
			numero: f.numero,
			dateEmission: f.dateEmission ? iso(f.dateEmission) : '',
			dateEcheance: f.dateEcheance ? iso(f.dateEcheance) : '',
			note: f.note,
			cotisationType: f.cotisation?.type ?? '',
			cotisationDebut: f.cotisation ? iso(f.cotisation.debut) : '',
			cotisationFin: f.cotisation ? iso(veille(f.cotisation.fin)) : '',
			cotisationSieges: f.cotisation ? String(f.cotisation.sieges) : '1'
		}
	);
	const lignesValues = $derived(
		form?.lignes ?? f.lignes.map((l) => ({ libelle: l.libelle, quantite: String(l.quantite), prix: String(l.prixUnitaire), categorie: l.categorie ?? '' }))
	);

	const nature = $derived(f.type === 'note_de_credit' ? 'note de crédit' : 'facture');
	// The categories a line of this invoice can take: income if issued, expenses if received.
	const categoriesLignes = $derived(categoriesPour(f.sens));
	const title = $derived(f.numero ? `${f.type === 'note_de_credit' ? 'Note de crédit' : 'Facture'} ${f.numero}` : `Brouillon de ${nature}`);

	// Which forms are being sent: each button is disabled and says so meanwhile (docs/DESIGN.md).
	let pending = $state<Record<string, boolean>>({});

	// The credit note form: which lines, for how much (all each can still be credited, by default).
	let crediting = $state(false);
	const montantAffiche = (n: number) => n.toFixed(2).replace('.', ',');
	// Seeded once from the load (the page moves to the new credit note on success).
	let credit = $state<Record<number, { coche: boolean; montant: string }>>(
		untrack(() => Object.fromEntries(data.aCrediter.map((l) => [l.ligneId, { coche: false, montant: montantAffiche(l.reste) }])))
	);
	const resteACrediter = $derived(data.aCrediter.reduce((t, l) => t + l.reste, 0));
	const montantSaisi = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.'));
	const totalCredit = $derived(
		data.aCrediter.reduce((t, l) => {
			const c = credit[l.ligneId];
			const m = c?.coche ? montantSaisi(c.montant) : 0;
			return t + (Number.isFinite(m) && m > 0 ? m : 0);
		}, 0)
	);
	const creditTotal = $derived(Math.abs(totalCredit - resteACrediter) < 0.005);
	function toutCocher(oui: boolean) {
		for (const l of data.aCrediter) {
			const c = credit[l.ligneId];
			if (!c || l.reste <= 0) continue;
			c.coche = oui;
			if (oui) c.montant = montantAffiche(l.reste);
		}
	}
	function envoi(nom: string, confirmation: string | null = null, reset = false): SubmitFunction {
		return ({ cancel }) => {
			if (confirmation && !confirm(confirmation)) return cancel();
			pending[nom] = true;
			return async ({ update }) => {
				await update({ reset });
				pending[nom] = false;
			};
		};
	}
	const confirmationValidation = $derived(
		f.type === 'note_de_credit'
			? `Numéroter cette note de crédit et générer son PDF ? La facture ${f.factureOrigineNumero ?? ''} sera annulée, avec la cotisation qu'elle ouvrait.`
			: 'Numéroter cette facture et générer son PDF ? Elle ne pourra plus être modifiée : une erreur se corrigera par une note de crédit.'
	);
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const petite = 'text-xs font-bold uppercase underline disabled:opacity-50';
	const h2 = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';

	// The invoice's money, by date: the movements allocated to it (lettrages) and the credit notes
	// issued against it, each linking to its page.
	const suivi = $derived(
		[
			...data.mouvements.map((m) => ({
				cle: `m${m.lettrageId}`,
				date: m.date,
				libelle: m.entree ? 'Virement reçu' : 'Virement envoyé',
				href: `/compta/banque/mouvements/${m.mouvementId}`,
				montant: m.montant,
				detail: m.compteNom
			})),
			...data.notesDeCredit.map((n) => ({
				cle: `n${n.id}`,
				date: n.date,
				libelle: `Note de crédit ${n.numero ?? ''}`.trim(),
				href: `/compta/factures/${n.id}`,
				montant: -n.total,
				detail: n.statut === 'annulee' ? 'annulée' : null
			}))
		].sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0))
	);
	// Name of the PDF chosen for a received invoice, shown in the file field.
	let pdfNom = $state<string | null>(null);
</script>

{#snippet primaire(nom: string, idle: string, working: string, disabled = false)}
	<button type="submit" disabled={disabled || pending[nom]} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
		{pending[nom] ? working : idle}
	</button>
{/snippet}

<svelte:head>
	<title>{title} — Compta — Passport</title>
</svelte:head>

<section>
	<a href="/compta/factures?sens={f.sens}" class="mb-4 inline-block text-sm">← Retour aux factures</a>
	<h1 class="mb-2 bg-black px-4 py-3 text-base font-bold text-white uppercase">{title}</h1>
	<p class="mb-6 text-sm text-gray-600">
		{f.type === 'note_de_credit' ? 'Note de crédit' : 'Facture'} {f.sens === 'emise' ? 'émise' : 'reçue'} · {f.tiers.nom}
	</p>

	<div class="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
		<div class="space-y-1 border border-black p-4 text-sm">
			<p>
				<span class="font-bold uppercase">Statut :</span>
				<span class="font-bold {FACTURE_STATUT_CLASS[f.statut]}">{factureStatutLabel(f.statut, f.type)}</span>{f.payeeLe ? ` le ${fmt(f.payeeLe)}` : ''}
			</p>
			<p>
				<span class="font-bold uppercase">{f.sens === 'emise' ? 'Client' : 'Fournisseur'} :</span>
				<a href="/compta/tiers/{f.tiersId}">{f.tiers.nom}</a>
			</p>
			<p><span class="font-bold uppercase">Date :</span> {fmt(f.dateEmission)}</p>
			<p><span class="font-bold uppercase">Échéance :</span> {fmt(f.dateEcheance)}</p>
			<p>
				<span class="font-bold uppercase">Total :</span>
				<span class="font-bold">{amountFormat.format(f.total)}</span>
				{#if f.lettre > 0 && f.statut !== 'payee'}
					<span class="block text-xs text-gray-600">dont {amountFormat.format(f.lettre)} {f.type === 'note_de_credit' ? 'déjà remboursés' : 'déjà reçus'} par mouvement bancaire</span>
				{/if}
				{#if f.credite > 0}
					<span class="block text-xs text-gray-600">
						{f.type === 'note_de_credit' ? `dont ${amountFormat.format(f.credite)} déduits de la facture d'origine` : `dont ${amountFormat.format(f.credite)} crédités par note de crédit`}
					</span>
				{/if}
				{#if f.statut === 'validee'}
					<span class="block text-xs font-bold">{f.type === 'note_de_credit' ? 'Reste à rembourser' : 'Reste à payer'} : {amountFormat.format(data.resteDu)}</span>
				{/if}
			</p>
			{#if f.communicationStructuree}
				<p><span class="font-bold uppercase">Communication :</span> <span class="font-mono">{f.communicationStructuree}</span></p>
			{/if}
			{#if f.factureOrigineId}
				<p>
					<span class="font-bold uppercase">Crédite :</span>
					<a href="/compta/factures/{f.factureOrigineId}">{f.factureOrigineNumero ? `la facture ${f.factureOrigineNumero}` : 'la facture d’origine'}</a>
				</p>
			{/if}
			{#if f.referenceExterne}
				<p><span class="font-bold uppercase">Référence Dolibarr :</span> <span class="text-gray-500">{f.referenceExterne}</span></p>
			{/if}
			{#if f.cotisation}
				<p>
					<span class="font-bold uppercase">Cotisation :</span>
					{f.cotisation.type === 'sponsoring' ? 'Sponsoring' : 'Cotisation'} du {fmt(f.cotisation.debut)} au
					{fmt(veille(f.cotisation.fin))}, {pluriel(f.cotisation.sieges, 'siège')}
					{#if f.cotisationId}<span class="text-gray-500">(créée)</span>{/if}
				</p>
			{/if}
			{#if f.statut !== 'brouillon' && f.statut !== 'annulee'}
				<form method="POST" action="?/rubrique" class="pt-3" use:enhance={envoi('rubrique')}>
					<label class={labelClass} for="rubrique">Rubrique des comptes annuels</label>
					<select
						id="rubrique"
						name="rubrique"
						disabled={pending.rubrique}
						onchange={(e) => e.currentTarget.form?.requestSubmit()}
						class="w-full border border-black px-3 py-2 text-sm disabled:opacity-50"
					>
						<option value="" selected={!f.rubrique}>{RUBRIQUE_LABEL[data.rubriqueParDefaut]} (par défaut)</option>
						{#each rubriques as r (r)}
							<option value={r} selected={f.rubrique === r}>{RUBRIQUE_LABEL[r as Rubrique]}</option>
						{/each}
					</select>
					<p class="mt-1 text-xs text-gray-500">
						{pending.rubrique ? 'Enregistrement…' : 'Pour les lignes sans catégorie. Enregistrée dès que tu la changes.'}
					</p>
				</form>
			{/if}
		</div>

		<div class="flex flex-col gap-4">
			{#if f.hasPdf || f.hasUbl || f.sens === 'recue'}
				<div class="border border-black p-4 text-sm">
					<h3 class="mb-4 text-sm font-bold uppercase">Documents</h3>
					{#if f.hasPdf}
						<a href="/compta/factures/{f.id}/pdf" class="no-underline-fx btn-primary inline-block px-4 py-2 text-sm">Télécharger le PDF</a>
					{:else if f.sens === 'recue'}
						<form method="POST" action="?/attachPdf" enctype="multipart/form-data" use:enhance={envoi('attachPdf', null, true)}>
							<label class={labelClass} for="pdf">Document du fournisseur</label>
							<p class="mb-2 text-xs text-gray-500">Une photo est enregistrée en PDF, sur une page A4.</p>
							<!-- The native input lies invisible over its box, like the photos of /incidents: the
							     box shows the chosen file, and the input stays focusable for the keyboard. -->
							<label
								for="pdf"
								class="relative mb-4 flex min-h-12 cursor-pointer items-center justify-center border border-dashed border-black px-3 py-3 text-center text-sm break-all hover:bg-gray-100 focus-within:bg-gray-100"
							>
								{pdfNom ?? '+ Choisir un PDF ou une photo (JPEG, PNG)'}
								<input
									id="pdf"
									name="pdf"
									type="file"
									accept="application/pdf,image/jpeg,image/png"
									required
									class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
									onchange={(e) => (pdfNom = e.currentTarget.files?.[0]?.name ?? null)}
								/>
							</label>
							{@render primaire('attachPdf', 'Enregistrer', 'Enregistrement…')}
						</form>
					{/if}
					{#if f.hasUbl}
						<p class="mt-4">
							<a href="/compta/factures/{f.id}/ubl" class={petite}>Télécharger l'UBL{f.sens === 'recue' ? ' du fournisseur' : ''}</a>
						</p>
						{#if f.sens === 'emise'}<p class="mt-1 text-xs text-gray-500">Format Peppol BIS 3.0, à déposer sur Doccle.</p>{/if}
					{/if}
				</div>
			{/if}

			{#if f.sens === 'emise' && (f.statut === 'validee' || f.statut === 'payee')}
				<form method="POST" action="?/envoyer" class="border border-black p-4 text-sm" use:enhance={envoi('envoyer')}>
					<h3 class="mb-4 text-sm font-bold uppercase">Envoi par email</h3>
					<p class="mb-2">
						{#if f.envoyeeLe}
							Envoyée le {dateTimeFormat.format(f.envoyeeLe)} à <span class="font-mono text-xs">{f.envoyeeA}</span>.
						{:else}
							<span class="text-orange-700">Pas encore envoyée.</span>
						{/if}
					</p>
					{#if data.destinataires.length > 0}
						<p class="mb-4 text-xs text-gray-600">Destinataires : <span class="font-mono">{data.destinataires.join(', ')}</span></p>
					{:else}
						<p class="mb-4 text-xs text-orange-700">
							Aucune adresse email sur ce tiers ni sur une personne « reçoit les factures » : ajoute-en une sur
							<a href="/compta/tiers/{f.tiersId}">sa fiche</a> pour pouvoir envoyer.
						</p>
					{/if}
					{#if !data.mailConfigured}
						<p class="mb-4 text-xs text-orange-700">
							Aucune boîte Gmail connectée : <a href="/compta/parametres#gmail">connecte-la</a> pour pouvoir envoyer.
						</p>
					{/if}
					{@render primaire(
						'envoyer',
						f.envoyeeLe ? 'Renvoyer par email' : 'Envoyer par email',
						'Envoi…',
						!data.mailConfigured || data.destinataires.length === 0
					)}
				</form>
			{/if}

			{#if f.statut === 'brouillon'}
				<div class="border border-black p-4 text-sm">
					<h3 class="mb-4 text-sm font-bold uppercase">Validation</h3>
					<p class="mb-4 text-xs text-gray-500">
						La {nature} reçoit son numéro et son PDF. Elle ne se modifie plus ensuite.
					</p>
					<form method="POST" action="?/valider" use:enhance={envoi('valider', confirmationValidation)}>
						{@render primaire('valider', 'Numéroter et générer le PDF', 'Génération…', data.emissionImpossible !== null)}
					</form>
					{#if data.emissionImpossible}
						<p class="mt-2 text-xs text-orange-700">
							{data.emissionImpossible}
							<a href="/compta/tiers/{f.tiersId}">Ouvrir la fiche du tiers</a>
						</p>
					{/if}
					<form
						method="POST"
						action="?/annuler"
						class="mt-4"
						use:enhance={envoi('annuler', 'Annuler ce brouillon ? Il restera dans la liste, marqué annulé, et ne pourra plus être validé.')}
					>
						<button type="submit" disabled={pending.annuler} class="{petite} text-red-700">
							{pending.annuler ? 'Annulation…' : 'Annuler le brouillon'}
						</button>
					</form>
				</div>
			{:else if f.statut === 'validee'}
				<form method="POST" action="?/marquerPayee" class="border border-black p-4 text-sm" use:enhance={envoi('marquerPayee')}>
					<h3 class="mb-4 text-sm font-bold uppercase">{f.type === 'note_de_credit' ? 'Remboursement' : 'Paiement'}</h3>
					<div class="mb-4">
						<label class={labelClass} for="payeeLe">{f.type === 'note_de_credit' ? 'Date du remboursement' : 'Date du paiement'}</label>
						<input id="payeeLe" type="date" name="payeeLe" value={data.today} class="w-full border border-black px-3 py-2 text-sm" />
						<p class="mt-1 text-xs text-gray-500">Pour un paiement qui n'apparaît pas dans un compte bancaire importé.</p>
					</div>
					{@render primaire(
						'marquerPayee',
						f.type === 'note_de_credit' ? 'Marquer remboursée' : 'Marquer payée',
						'Enregistrement…'
					)}
				</form>
			{:else if f.statut === 'payee'}
				<form
					method="POST"
					action="?/annulerPaiement"
					class="border border-black p-4 text-sm"
					use:enhance={envoi('annulerPaiement', 'Retirer ce paiement ? La facture redeviendra à payer.')}
				>
					<h3 class="mb-4 text-sm font-bold uppercase">Paiement</h3>
					{#if f.lettre > 0}
						<p class="mb-4 text-xs text-gray-600">
							Payée par un mouvement bancaire : pour annuler le paiement, retire le lettrage sur le mouvement.
						</p>
					{/if}
					<button type="submit" disabled={f.lettre > 0 || pending.annulerPaiement} class="{petite} text-red-700">
						{pending.annulerPaiement ? 'Annulation…' : 'Annuler le paiement'}
					</button>
				</form>
			{/if}

			{#if (f.sens === 'emise' && f.type === 'facture' && (f.statut === 'validee' || f.statut === 'payee')) || (f.sens === 'recue' && f.statut !== 'brouillon')}
				<div class="border border-black p-4 text-sm">
					<div class="flex flex-wrap gap-4">
						{#if f.sens === 'emise'}
							{#if resteACrediter > 0}
								<a href="#note-de-credit" onclick={() => (crediting = true)} class="{petite} no-underline-fx">Créer une note de crédit</a>
							{:else}
								<p class="text-xs text-gray-500">Entièrement créditée.</p>
							{/if}
						{:else}
							<button type="button" onclick={() => (correcting = !correcting)} aria-expanded={correcting} class={petite}>
								{correcting ? 'Fermer la modification' : 'Modifier'}
							</button>
							<form
								method="POST"
								action="?/supprimer"
								use:enhance={envoi('supprimer', 'Supprimer cette facture reçue ? À réserver à un doublon ou à une erreur.')}
							>
								<button type="submit" disabled={f.lettre > 0 || pending.supprimer} class="{petite} text-red-700">
									{pending.supprimer ? 'Suppression…' : 'Supprimer'}
								</button>
							</form>
						{/if}
					</div>
					{#if f.sens === 'emise'}
						<p class="mt-1 text-xs text-gray-500">Rembourse ou annule tout ou partie de la facture, ligne par ligne.</p>
					{:else if f.lettre > 0}
						<p class="mt-1 text-xs text-gray-500">Un paiement est lettré sur cette facture : retire-le avant de la supprimer.</p>
					{/if}
				</div>
			{/if}
		</div>
	</div>

	{#if f.statut === 'brouillon'}
		<h2 class={h2}>Modifier le brouillon</h2>
		<div class="mb-6">
			<FactureForm action="?/update" tiers={data.tiers} {values} lignes={lignesValues} sensLocked={f.sens} />
		</div>
	{:else if correcting && f.sens === 'recue'}
		<h2 class={h2}>Modifier la facture reçue</h2>
		<div class="mb-6">
			<FactureForm action="?/corriger" tiers={data.tiers} {values} lignes={lignesValues} sensLocked="recue" />
		</div>
	{:else}
		<h2 class={h2}>Lignes</h2>
		<div class="mb-6">
			<!-- The category is the one thing still chosen here: it sorts the books, it isn't printed.
			     One table of fields, stacked as cards below sm (docs/DESIGN.md, the journal's annex). -->
			<form method="POST" action="?/categories" use:enhance={envoi('categories')}>
				<table class="block w-full border-collapse text-sm sm:table">
					<thead class="hidden sm:table-header-group">
						<tr class="bg-black text-white uppercase">
							<th class="border border-black px-3 py-2 text-left">Description</th>
							<th class="border border-black px-3 py-2 text-left">Catégorie</th>
							<th class="border border-black px-3 py-2 text-right">Quantité</th>
							<th class="border border-black px-3 py-2 text-right">Prix unitaire</th>
							<th class="border border-black px-3 py-2 text-right">Total</th>
						</tr>
					</thead>
					<tbody class="block space-y-2 sm:table-row-group sm:space-y-0">
						{#each f.lignes as l (l.id)}
							<tr class="block border border-black p-3 sm:table-row sm:border-0 sm:p-0">
								<td class="block font-bold sm:table-cell sm:border sm:border-black sm:px-3 sm:py-2 sm:font-normal">
									{l.libelle}
									{#if f.sens === 'recue' && (f.statut === 'validee' || f.statut === 'payee')}
										<!-- A machine or a piece of furniture bought with it goes in the register of assets. -->
										<a href="/compta/biens?facture={f.id}&ligne={l.id}" class="mt-1 block text-xs font-normal">Enregistrer comme bien</a>
									{/if}
								</td>
								<td class="mt-2 block sm:mt-0 sm:table-cell sm:border sm:border-black sm:px-3 sm:py-1">
									<label class="{labelClass} sm:sr-only" for="categorie-{l.id}">Catégorie</label>
									<select id="categorie-{l.id}" name="categorie_{l.id}" class="w-full border border-black px-2 py-1 text-sm">
										<option value="" selected={!l.categorie}>—</option>
										{#each categoriesLignes as c (c.code)}<option value={c.code} selected={l.categorie === c.code}>{c.label}</option>{/each}
									</select>
								</td>
								<td class="mt-2 block text-gray-600 sm:mt-0 sm:table-cell sm:border sm:border-black sm:px-3 sm:py-2 sm:text-right sm:text-black">
									<span class="sm:hidden">{quantityFormat.format(l.quantite)} × {amountFormat.format(l.prixUnitaire)}</span>
									<span class="hidden sm:inline">{quantityFormat.format(l.quantite)}</span>
								</td>
								<td class="hidden sm:table-cell sm:border sm:border-black sm:px-3 sm:py-2 sm:text-right">{amountFormat.format(l.prixUnitaire)}</td>
								<td class="mt-1 block font-bold sm:mt-0 sm:table-cell sm:border sm:border-black sm:px-3 sm:py-2 sm:text-right sm:font-normal">{amountFormat.format(l.total)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
				<div class="mt-4 flex flex-wrap items-center gap-4">
					{@render primaire('categories', 'Enregistrer les catégories', 'Enregistrement…')}
					<p class="text-xs text-gray-500">Pour la déclaration et les comptes annuels. Une ligne sans catégorie suit la rubrique de la facture.</p>
				</div>
			</form>
			{#if f.note}<p class="mt-4 text-sm text-gray-600">{f.note}</p>{/if}
			{#if f.sens === 'emise' && f.statut !== 'annulee'}
				<p class="mt-4 text-xs text-gray-500">
					Une facture émise et numérotée ne se modifie pas : elle se corrige par une note de crédit, puis une nouvelle facture.
				</p>
			{/if}
		</div>
	{/if}

	{#if crediting && resteACrediter > 0}
		<h2 id="note-de-credit" class={h2}>Note de crédit</h2>
		<form
			method="POST"
			action="?/noteDeCredit"
			class="mb-6 border border-black p-4 text-sm"
			use:enhance={envoi(
				'noteDeCredit',
				creditTotal
					? `Créditer ${amountFormat.format(totalCredit)}, tout ce que la facture vaut encore ? Elle sera annulée, avec la cotisation qu'elle portait.`
					: `Créditer ${amountFormat.format(totalCredit)} ? La facture restera due pour le reste.`
			)}
		>
			<p class="mb-4 text-xs text-gray-500">
				Coche les lignes à créditer et ajuste le montant pour un crédit partiel. La note de crédit est numérotée à part (NC-…) et
				validée tout de suite. Ce que la facture doit encore est déduit ; si elle était déjà payée, la note est à rembourser.
			</p>
			<div class="mb-4 flex gap-4">
				<button type="button" onclick={() => toutCocher(true)} class={petite}>Tout créditer</button>
				<button type="button" onclick={() => toutCocher(false)} class={petite}>Tout décocher</button>
			</div>
			<div class="mb-4 space-y-2">
				{#each data.aCrediter as l (l.ligneId)}
					{@const c = credit[l.ligneId]}
					<div class="grid grid-cols-1 items-center gap-2 border border-black p-3 md:grid-cols-2 {l.reste <= 0 ? 'text-gray-500' : ''}">
						<label class="flex items-start gap-2">
							<input type="checkbox" name="ligne" value={l.ligneId} bind:checked={c.coche} disabled={l.reste <= 0} class="mt-1" />
							<span>
								<span class="font-bold">{l.libelle}</span>
								<span class="block text-xs text-gray-600">
									{quantityFormat.format(l.quantite)} × {amountFormat.format(l.prixUnitaire)} = {amountFormat.format(l.total)}
									{#if l.dejaCredite > 0} · déjà crédité {amountFormat.format(l.dejaCredite)}{/if}
									{#if l.reste <= 0} · entièrement créditée{/if}
								</span>
							</span>
						</label>
						{#if l.reste > 0}
							<div>
								<label class="mb-1 block text-sm font-bold uppercase" for="montant_{l.ligneId}">
									Montant à créditer <span class="text-xs font-normal normal-case">(au plus {amountFormat.format(l.reste)})</span>
								</label>
								<input
									id="montant_{l.ligneId}"
									name="montant_{l.ligneId}"
									type="text"
									inputmode="decimal"
									bind:value={c.montant}
									disabled={!c.coche}
									class="w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300 disabled:opacity-50"
								/>
							</div>
						{/if}
					</div>
				{/each}
			</div>
			<div class="mb-4">
				<label class="mb-1 block text-sm font-bold uppercase" for="motif">Motif <span class="text-xs font-normal normal-case">(optionnel)</span></label>
				<input id="motif" name="motif" type="text" maxlength="500" placeholder="Remise accordée, prestation annulée…" class="w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300" />
				<p class="mt-1 text-xs text-gray-500">Imprimé sur la note de crédit.</p>
			</div>
			<p class="mb-4 font-bold">
				À créditer : {amountFormat.format(totalCredit)}
				<span class="font-normal text-gray-600">
					{totalCredit <= 0 ? '' : creditTotal ? '· la facture sera annulée' : '· la facture restera due pour le reste'}
				</span>
			</p>
			<div class="flex flex-wrap items-center gap-4">
				<button type="submit" disabled={totalCredit <= 0 || pending.noteDeCredit} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
					{pending.noteDeCredit ? 'Création…' : 'Créer la note de crédit'}
				</button>
				<button type="button" onclick={() => (crediting = false)} class="text-sm underline">Annuler</button>
			</div>
		</form>
	{/if}

	{#if f.statut !== 'brouillon'}
		<h2 class={h2}>{f.type === 'note_de_credit' ? 'Remboursement' : 'Paiements et notes de crédit'}</h2>
		{#if suivi.length > 0}
			<ul class="mb-6 space-y-1 border border-black p-4 text-sm">
				{#each suivi as s (s.cle)}
					<li>
						{fmt(s.date)} : <a href={s.href}>{s.libelle}</a>, {amountFormat.format(s.montant)}
						{#if s.detail}<span class="text-gray-500">({s.detail})</span>{/if}
					</li>
				{/each}
			</ul>
		{:else if f.statut === 'payee'}
			<p class="mb-6 border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
				{f.type === 'note_de_credit' ? 'Marquée remboursée' : 'Marquée payée'} à la main{f.payeeLe ? ` le ${fmt(f.payeeLe)}` : ''}, sans mouvement bancaire lié.
			</p>
		{:else}
			<p class="mb-6 border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
				{f.type === 'note_de_credit' ? 'Aucun remboursement lié pour le moment.' : 'Aucun paiement ni note de crédit pour le moment.'}
			</p>
		{/if}
	{/if}

	{#if data.rappels.length > 0}
		<h2 class={h2}>Rappels envoyés</h2>
		<ul class="mb-6 border border-black p-4 text-sm">
			{#each data.rappels as r (r.id)}
				<li>
					{dateTimeFormat.format(r.envoyeLe)} : rappel n° {r.niveau} à <span class="font-mono text-xs">{r.envoyeA}</span>, par {r.envoyePar}
					(restait {amountFormat.format(r.reste)})
				</li>
			{/each}
		</ul>
	{/if}

	<h2 class={h2}>Historique et notes internes</h2>
	<form method="POST" action="?/note" class="mb-4 border border-black p-4" use:enhance={envoi('note', null, true)}>
		<div class="mb-4">
			<label for="note-interne" class={labelClass}>Ajouter une note interne</label>
			<textarea
				id="note-interne"
				name="texte"
				rows="2"
				required
				maxlength={data.noteMax}
				value={form?.noteTexte ?? ''}
				class="w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300"
			></textarea>
			<p class="mt-1 text-xs text-gray-500">Visible par la trésorerie seulement : jamais imprimée sur la facture, jamais envoyée.</p>
		</div>
		{@render primaire('note', 'Ajouter la note', 'Ajout…')}
	</form>
	{#if data.journal.length > 0}
		<ol class="border border-black text-sm">
			{#each data.journal as e (e.id)}
				<li class="border-b border-black px-4 py-2 last:border-b-0 {e.action === 'note' ? 'bg-gray-100' : ''}">
					<p>
						<span class="text-gray-600">{dateTimeFormat.format(e.creeLe)}</span> ·
						{#if e.action === 'note'}
							<span class="inline-flex border border-black px-2 py-0.5 text-xs font-bold uppercase">{FACTURE_JOURNAL_LABEL[e.action]}</span>
						{:else}
							<span class="font-bold">{FACTURE_JOURNAL_LABEL[e.action] ?? e.action}</span>
						{/if}
						{#if precision(e)}<span class="text-gray-600"> ({precision(e)})</span>{/if}
						· {e.acteurLabel}
					</p>
					{#if e.texte}<p class="mt-1 whitespace-pre-line">{e.texte}</p>{/if}
				</li>
			{/each}
		</ol>
	{:else}
		<p class="border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Rien d'enregistré pour cette facture pour l'instant.</p>
	{/if}
</section>
