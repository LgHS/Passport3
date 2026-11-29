<script lang="ts">
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import FactureForm from '$lib/components/compta/FactureForm.svelte';
	import { FACTURE_JOURNAL_LABEL, FACTURE_STATUT_CLASS, factureStatutLabel } from '$lib/compta';
	import { RUBRIQUE_LABEL, RUBRIQUES_DEPENSES, RUBRIQUES_RECETTES, type Rubrique } from '$lib/rubriques';
	import type { PageData } from './$types';

	// Typed by hand rather than through ActionData: the server funnels every action through a
	// generic helper (run<T>), which SvelteKit's inference flattens to {}.
	interface FormResult {
		success?: string;
		error?: string;
		values?: Record<string, string>;
		lignes?: { libelle: string; quantite: string; prix: string }[];
		noteTexte?: string;
	}

	let { data, form }: { data: PageData; form: FormResult | null } = $props();

	const f = $derived(data.facture);
	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const quantityFormat = new Intl.NumberFormat('fr-BE', { maximumFractionDigits: 3 });
	const fmt = (d: Date | null) => (d ? dateFormat.format(d) : '—');
	const iso = (d: Date) => d.toISOString().slice(0, 10);
	// The reader's own calendar day for a form default — toISOString() would say yesterday between
	// midnight and 2am in Brussels.
	const today = new Date().toLocaleDateString('en-CA');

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
		if (typeof d.via === 'string' && VIA[d.via]) parts.push(VIA[d.via]);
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
			objet: f.objet,
			note: f.note,
			cotisationType: f.cotisation?.type ?? '',
			cotisationDebut: f.cotisation ? iso(f.cotisation.debut) : '',
			cotisationFin: f.cotisation ? iso(new Date(f.cotisation.fin.getTime() - 86_400_000)) : '',
			cotisationSieges: f.cotisation ? String(f.cotisation.sieges) : '1'
		}
	);
	const lignesValues = $derived(
		form?.lignes ?? f.lignes.map((l) => ({ libelle: l.libelle, quantite: String(l.quantite), prix: String(l.prixUnitaire) }))
	);

	const title = $derived(
		f.type === 'note_de_credit' ? `Note de crédit ${f.numero ?? `(brouillon #${f.id})`}` : `Facture ${f.numero ?? `(brouillon #${f.id})`}`
	);
	const btn =
		'border border-black px-4 py-2 text-sm font-bold uppercase transition-colors hover:bg-black hover:text-white disabled:opacity-50';
</script>

<svelte:head>
	<title>{title} — Compta — Passport</title>
</svelte:head>

<section>
	<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
		<h1 class="bg-black px-4 py-3 text-base font-bold text-white uppercase">
			{title}
			<span class="ml-2 text-xs font-normal opacity-70">{f.sens === 'emise' ? 'émise' : 'reçue'}</span>
		</h1>
		<a href="/compta/factures?sens={f.sens}" class="text-sm">← Factures</a>
	</div>

	<div class="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
		<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border border-black p-4 text-sm">
			<dt class="font-bold uppercase">Statut</dt>
			<dd class="font-bold {FACTURE_STATUT_CLASS[f.statut]}">{factureStatutLabel(f.statut, f.type)}{f.payeeLe ? ` le ${fmt(f.payeeLe)}` : ''}</dd>
			<dt class="font-bold uppercase">{f.sens === 'emise' ? 'Client' : 'Fournisseur'}</dt>
			<dd><a href="/compta/tiers/{f.tiersId}">{f.tiers.nom}</a></dd>
			<dt class="font-bold uppercase">Date</dt><dd>{fmt(f.dateEmission)}</dd>
			<dt class="font-bold uppercase">Échéance</dt><dd>{fmt(f.dateEcheance)}</dd>
			<dt class="font-bold uppercase">Total</dt>
			<dd class="font-bold">
				{amountFormat.format(f.total)}
				{#if f.lettre > 0 && f.statut !== 'payee'}
					<span class="block text-xs font-normal text-gray-600">dont {amountFormat.format(f.lettre)} déjà reçus par mouvement bancaire</span>
				{/if}
			</dd>
			{#if f.statut !== 'brouillon' && f.statut !== 'annulee'}
				<dt class="font-bold uppercase">Rubrique</dt>
				<dd>
					<form method="POST" action="?/rubrique" use:enhance>
						<select name="rubrique" aria-label="Rubrique des comptes annuels" onchange={(e) => e.currentTarget.form?.requestSubmit()} class="w-full border border-black px-3 py-2 text-sm">
							<option value="" selected={!f.rubrique}>{RUBRIQUE_LABEL[data.rubriqueParDefaut]} (par défaut)</option>
							{#each rubriques as r (r)}
								<option value={r} selected={f.rubrique === r}>{RUBRIQUE_LABEL[r as Rubrique]}</option>
							{/each}
						</select>
					</form>
				</dd>
			{/if}
			{#if f.communicationStructuree}
				<dt class="font-bold uppercase">Communication</dt><dd class="font-mono">{f.communicationStructuree}</dd>
			{/if}
			{#if f.factureOrigineId}
				<dt class="font-bold uppercase">Annule</dt>
				<dd><a href="/compta/factures/{f.factureOrigineId}">{f.factureOrigineNumero ?? `#${f.factureOrigineId}`}</a></dd>
			{/if}
			{#if f.referenceExterne}
				<dt class="font-bold uppercase">Réf. Dolibarr</dt><dd class="text-gray-500">{f.referenceExterne}</dd>
			{/if}
			{#if f.cotisation}
				<dt class="font-bold uppercase">Cotisation</dt>
				<dd>
					{f.cotisation.type === 'sponsoring' ? 'Sponsoring' : 'Cotisation'} du {fmt(f.cotisation.debut)} au
					{fmt(new Date(f.cotisation.fin.getTime() - 86_400_000))}, {f.cotisation.sieges} siège(s)
					{#if f.cotisationId}<span class="text-gray-500">(créée)</span>{/if}
				</dd>
			{/if}
		</dl>

		<div class="flex flex-col gap-2">
			{#if f.hasPdf}
				<a href="/compta/factures/{f.id}/pdf" class="no-underline-fx btn-primary inline-block px-4 py-2 text-center text-sm">Télécharger le PDF</a>
			{/if}
			{#if f.hasUbl}
				<a href="/compta/factures/{f.id}/ubl" class="no-underline-fx {btn} text-center" title="Peppol BIS 3.0, à déposer sur Doccle">
					Télécharger l'UBL{f.sens === 'recue' ? ' du fournisseur' : ' (Peppol)'}
				</a>
			{/if}
			{#if f.sens === 'emise' && (f.statut === 'validee' || f.statut === 'payee')}
				<form method="POST" action="?/envoyer" class="border border-black p-3 text-sm" use:enhance>
					<p class="mb-2">
						{#if f.envoyeeLe}
							Envoyée le {new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeStyle: 'short' }).format(f.envoyeeLe)}
							à <span class="font-mono text-xs">{f.envoyeeA}</span>.
						{:else}
							<span class="text-orange-700">Pas encore envoyée.</span>
						{/if}
					</p>
					{#if data.destinataires.length > 0}
						<p class="mb-2 text-xs text-gray-600">Destinataires : <span class="font-mono">{data.destinataires.join(', ')}</span></p>
					{:else}
						<p class="mb-2 text-xs text-red-700">Aucune adresse email sur ce tiers ni sur une personne « reçoit les factures ».</p>
					{/if}
					<button type="submit" disabled={!data.mailConfigured || data.destinataires.length === 0} class="{btn} w-full" title={data.mailConfigured ? '' : 'Aucune boîte Gmail connectée'}>
						{f.envoyeeLe ? 'Renvoyer par email' : 'Envoyer par email'}
					</button>
				</form>
			{/if}
			{#if !f.hasPdf && f.sens === 'recue'}
				<form method="POST" action="?/attachPdf" enctype="multipart/form-data" class="border border-black p-3 text-sm" use:enhance>
					<label class="mb-1 block text-sm font-bold uppercase" for="pdf">Joindre le PDF du fournisseur</label>
					<input id="pdf" name="pdf" type="file" accept="application/pdf" required class="text-sm" />
					<button type="submit" class="{btn} mt-2">Enregistrer</button>
				</form>
			{/if}

			{#if f.statut === 'brouillon'}
				<form method="POST" action="?/valider" use:enhance>
					<button type="submit" class="btn-primary w-full px-4 py-2 text-sm disabled:opacity-50">Valider (numéroter et générer le PDF)</button>
				</form>
				<form method="POST" action="?/annuler" use:enhance>
					<button type="submit" class="{btn} w-full">Annuler le brouillon</button>
				</form>
			{:else if f.statut === 'validee'}
				<form method="POST" action="?/marquerPayee" class="flex gap-2" use:enhance>
					<input type="date" name="payeeLe" value={today} aria-label="Date du paiement" class="border border-black px-3 py-2 text-sm" />
					<button type="submit" class="{btn} flex-1">{f.type === 'note_de_credit' ? 'Marquer remboursée' : 'Marquer payée'}</button>
				</form>
			{/if}
			{#if f.statut === 'payee'}
				<form method="POST" action="?/annulerPaiement" use:enhance>
					<button type="submit" disabled={f.lettre > 0} title={f.lettre > 0 ? 'Payée par un mouvement bancaire : retire le lettrage sur le mouvement' : ''} class="{btn} w-full">
						Annuler le paiement
					</button>
				</form>
			{/if}
			{#if f.sens === 'recue' && f.statut !== 'brouillon'}
				<button type="button" onclick={() => (correcting = !correcting)} aria-expanded={correcting} class="{btn} w-full">{correcting ? 'Fermer la correction' : 'Corriger la facture'}</button>
				<form
					method="POST"
					action="?/supprimer"
					use:enhance={({ cancel }) => {
						if (!confirm('Supprimer cette facture reçue ? À réserver à un doublon ou à une erreur.')) cancel();
						return async ({ update }) => update();
					}}
				>
					<button type="submit" disabled={f.lettre > 0} title={f.lettre > 0 ? 'Un paiement est lettré sur cette facture' : ''} class="text-xs font-bold text-red-700 uppercase underline disabled:opacity-50">Supprimer</button>
				</form>
			{/if}
			{#if f.sens === 'emise' && f.type === 'facture' && (f.statut === 'validee' || f.statut === 'payee')}
				<form method="POST" action="?/noteDeCredit" use:enhance>
					<button type="submit" class="{btn} w-full">Créer une note de crédit</button>
				</form>
			{/if}
		</div>
	</div>

	{#if f.statut === 'brouillon'}
		<h2 class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Modifier le brouillon</h2>
		<FactureForm action="?/update" tiers={data.tiers} {values} lignes={lignesValues} sensLocked={f.sens} />
	{:else if correcting && f.sens === 'recue'}
		<h2 class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Corriger la facture reçue</h2>
		<FactureForm action="?/corriger" tiers={data.tiers} {values} lignes={lignesValues} sensLocked="recue" submitLabel="Enregistrer la correction" />
	{:else}
		<h2 class="mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Lignes</h2>
		<!-- Mobile: stacked cards, no horizontal scroll. From sm: a real table instead. -->
		<div class="space-y-2 sm:hidden">
			{#each f.lignes as l (l.id)}
				<div class="border border-black p-3 text-sm">
					<p class="font-bold">{l.libelle}</p>
					<p class="mt-1 text-gray-600">{quantityFormat.format(l.quantite)} × {amountFormat.format(l.prixUnitaire)}</p>
					<p class="mt-1 font-bold">{amountFormat.format(l.total)}</p>
				</div>
			{/each}
		</div>

		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-black text-white uppercase">
						<th class="border border-black px-3 py-2 text-left">Description</th>
						<th class="border border-black px-3 py-2 text-right">Qté</th>
						<th class="border border-black px-3 py-2 text-right">P.U.</th>
						<th class="border border-black px-3 py-2 text-right">Total</th>
					</tr>
				</thead>
				<tbody>
					{#each f.lignes as l (l.id)}
						<tr>
							<td class="border border-black px-3 py-2">{l.libelle}</td>
							<td class="border border-black px-3 py-2 text-right">{quantityFormat.format(l.quantite)}</td>
							<td class="border border-black px-3 py-2 text-right">{amountFormat.format(l.prixUnitaire)}</td>
							<td class="border border-black px-3 py-2 text-right">{amountFormat.format(l.total)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if f.objet}<p class="mt-3 text-sm"><span class="font-bold uppercase">Objet :</span> {f.objet}</p>{/if}
		{#if f.note}<p class="mt-1 text-sm text-gray-600">{f.note}</p>{/if}
		{#if f.sens === 'emise' && f.statut !== 'annulee'}
			<p class="mt-4 text-xs text-gray-600">
				Une facture émise et numérotée ne se modifie pas : elle se corrige par une note de crédit, puis une nouvelle facture.
			</p>
		{/if}
	{/if}

	{#if data.rappels.length > 0}
		<h2 class="mt-6 mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Rappels envoyés</h2>
		<ul class="border border-black p-4 text-sm">
			{#each data.rappels as r (r.id)}
				<li>
					{dateTimeFormat.format(r.envoyeLe)} : rappel n° {r.niveau} à <span class="font-mono text-xs">{r.envoyeA}</span>, par {r.envoyePar}
					(restait {amountFormat.format(r.reste)})
				</li>
			{/each}
		</ul>
	{/if}

	<h2 class="mt-6 mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase">Historique et notes internes</h2>
	<form method="POST" action="?/note" class="mb-4 border border-black p-4" use:enhance={() => async ({ update }) => update({ reset: true })}>
		<label for="note-interne" class="mb-1 block text-sm font-bold uppercase">Ajouter une note interne</label>
		<textarea
			id="note-interne"
			name="texte"
			rows="2"
			required
			maxlength={data.noteMax}
			value={form?.noteTexte ?? ''}
			placeholder="Visible par la trésorerie seulement : jamais imprimée sur la facture, jamais envoyée."
			class="w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300"
		></textarea>
		<button type="submit" class="btn-primary mt-2 px-4 py-2 text-sm disabled:opacity-50">Ajouter la note</button>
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
