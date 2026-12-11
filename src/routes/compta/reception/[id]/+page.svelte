<script lang="ts">
	import TiersPicker from '$lib/components/compta/TiersPicker.svelte';
	import { enhance } from '$app/forms';
	import { showToast } from '$lib/stores/toast.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// Only the tiers ticked « Fournisseur » on their record.
	const fournisseurs = $derived(data.tiers.filter((t) => t.estFournisseur));
	const aucunFournisseur = 'Aucun fournisseur ne correspond. Coche « Fournisseur » sur la fiche du tiers, ou crée-le dans Tiers.';
	const d = $derived(data.document);
	const v = $derived(data.verification);
	const f = $derived(data.facture);

	const dateTimeFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Brussels' });
	const dateFormat = new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeZone: 'UTC' });
	const amountFormat = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
	const isoDate = (iso: string | null) => (iso ? dateFormat.format(new Date(`${iso}T00:00:00Z`)) : '—');

	// One busy flag per form (D1 of the compta's conventions).
	let importing = $state(false);
	let discarding = $state(false);
	let restoring = $state(false);

	$effect(() => {
		if (form && 'error' in form && form.error) showToast('error', form.error);
		else if (form && 'success' in form) showToast('success', 'Document remis à valider.');
	});

	const RESULTAT_LABEL: Record<string, string> = {
		pass: 'réussi',
		fail: 'échoué',
		softfail: 'échoué (souple)',
		neutral: 'neutre',
		none: 'absent',
		temperror: 'erreur temporaire',
		permerror: 'erreur'
	};
	const resultat = (r: string | null | undefined) => (r ? (RESULTAT_LABEL[r] ?? r) : 'non contrôlé');
	// A failed check is a warning (the treasurer can still confirm the origin), not an error.
	const couleur = (r: string | null | undefined) => (r === 'pass' ? 'text-green-700' : r ? 'text-orange-700' : 'text-gray-600');

	const h2 = 'mb-4 bg-black px-4 py-3 text-base font-bold text-white uppercase';
	const libelle = 'font-bold uppercase';
	const inputClass = 'w-full border border-black px-3 py-2 text-sm placeholder:text-gray-300';
	const labelClass = 'mb-1 block text-sm font-bold uppercase';
	const busy = (set: (v: boolean) => void) => () => {
		set(true);
		return async ({ update }: { update: () => Promise<void> }) => {
			await update();
			set(false);
		};
	};
	const enCours = $derived(importing || discarding || restoring);
</script>

<svelte:head>
	<title>Facture reçue — Compta — Passport</title>
</svelte:head>

<div class="flex flex-col gap-6 lg:flex-row lg:items-start">
	<section class="w-full lg:w-2/3">
		<a href="/compta/reception" class="mb-4 inline-block text-sm">← Retour à la réception Doccle</a>
		<h1 class="mb-6 bg-black px-4 py-3 text-base font-bold text-white uppercase">
			{f ? `${f.type === 'note_de_credit' ? 'Note de crédit' : 'Facture'} ${f.numero}` : 'Document reçu'}
		</h1>

		<h2 class={h2}>Origine du mail</h2>
		<div class="mb-6 border border-black p-4 text-sm">
			<p class="mb-4 font-bold uppercase {v.verifie ? 'text-green-700' : 'text-orange-700'}">
				{v.verifie ? 'Origine prouvée' : 'Origine non prouvée'}
			</p>
			<div class="space-y-1">
				<p class="break-all"><span class={libelle}>Expéditeur affiché :</span> {d.expediteur || '—'}</p>
				<p class="break-all"><span class={libelle}>Adresse réelle :</span> <span class="font-mono">{v.adresse ?? '—'}</span></p>
				<p>
					<span class={libelle}>Domaine :</span>
					<span class="font-mono">{v.domaine ?? '—'}</span>{#if v.domaineAccepte}<span class="text-green-700">, accepté ({v.domaineAccepte})</span
						>{:else}<span class="text-orange-700">, hors des domaines acceptés</span>{/if}
				</p>
				<p><span class={libelle}>Reçu le :</span> {dateTimeFormat.format(d.recuLe)}</p>
				<p>
					<span class={libelle}>DMARC (le domaine affiché est authentifié) :</span>
					<span class="font-bold {couleur(v.dmarc?.resultat)}">
						{resultat(v.dmarc?.resultat)}{v.dmarc?.domaine ? ` (${v.dmarc.domaine})` : ''}
					</span>
				</p>
				<p>
					<span class={libelle}>DKIM (signature du domaine) :</span>
					{#each v.dkim as k, i (i)}
						{#if i > 0},{/if}
						<span class="font-bold {couleur(k.resultat)}">{resultat(k.resultat)}{k.domaine ? ` (${k.domaine})` : ''}</span>
					{:else}
						<span class="font-bold text-gray-600">non contrôlé</span>
					{/each}
				</p>
				<p>
					<span class={libelle}>SPF (serveur d'envoi autorisé) :</span>
					<span class="font-bold {couleur(v.spf)}">{resultat(v.spf)}</span>
				</p>
				<p>
					<span class={libelle}>Contrôle enregistré par Gmail :</span>
					<span class="font-bold {v.enteteGmail ? 'text-green-700' : 'text-orange-700'}">{v.enteteGmail ? 'oui' : 'non'}</span>
				</p>
				<p><span class={libelle}>Sujet :</span> {d.sujet || '—'}</p>
			</div>
			{#if v.raisons.length > 0}
				<ul class="mt-4 list-disc border-t border-black pt-4 pl-5 text-orange-700">
					{#each v.raisons as r (r)}<li>{r}</li>{/each}
				</ul>
			{/if}
			{#if v.ecartes.length > 0}
				<h3 class="mt-4 border-t border-black pt-4 text-sm font-bold uppercase">Pièces jointes non retenues</h3>
				<ul class="list-disc pl-5 text-gray-600">
					{#each v.ecartes as e (e)}<li>{e}</li>{/each}
				</ul>
			{/if}
		</div>

		<h2 class={h2}>Facture</h2>
		{#if f}
			<div class="mb-4 space-y-1 border border-black p-4 text-sm">
				<p>
					<span class={libelle}>Fournisseur :</span>
					{f.fournisseur.nom}{#if f.fournisseur.numeroEntreprise ?? f.fournisseur.tva}, <span class="font-mono"
							>{f.fournisseur.numeroEntreprise ?? f.fournisseur.tva}</span
						>{/if}
				</p>
				{#if f.fournisseur.adresse || f.fournisseur.ville}
					<p>
						<span class={libelle}>Adresse :</span>
						{[f.fournisseur.adresse, [f.fournisseur.codePostal, f.fournisseur.ville].filter(Boolean).join(' ')].filter(Boolean).join(', ')}
					</p>
				{/if}
				<p>
					<span class={libelle}>Dans les tiers :</span>
					{#if data.fournisseurConnu}
						<a href="/compta/tiers/{data.fournisseurConnu.id}">{data.fournisseurConnu.nom}</a>
					{:else}
						<span class="text-orange-700">inconnu, sera créé à l'import</span>
					{/if}
				</p>
				<p><span class={libelle}>Date :</span> {isoDate(f.dateEmission)}</p>
				<p><span class={libelle}>Échéance :</span> {isoDate(f.dateEcheance)}</p>
			</div>
			<!-- Mobile : cartes empilées. À partir de sm : un vrai tableau. -->
			<div class="mb-6 space-y-2 sm:hidden">
				{#each f.lignes as l, i (i)}
					<div class="border border-black p-3 text-sm">
						<p class="font-bold">{l.libelle}</p>
						<p class="mt-1"><span class={libelle}>Quantité :</span> {l.quantite}</p>
						<p class="mt-1"><span class={libelle}>Prix (TVAC) :</span> {amountFormat.format(l.prixUnitaire)}</p>
					</div>
				{/each}
				<div class="border border-black bg-gray-100 p-3 text-sm font-bold">Total à payer : {amountFormat.format(f.total)}</div>
			</div>

			<div class="mb-6 hidden overflow-x-auto sm:block">
				<table class="w-full border-collapse text-sm">
					<thead>
						<tr class="bg-black text-white uppercase">
							<th class="border border-black px-3 py-2 text-left">Libellé</th>
							<th class="border border-black px-3 py-2 text-right">Quantité</th>
							<th class="border border-black px-3 py-2 text-right">Prix (TVAC)</th>
						</tr>
					</thead>
					<tbody>
						{#each f.lignes as l, i (i)}
							<tr>
								<td class="border border-black px-3 py-2">{l.libelle}</td>
								<td class="border border-black px-3 py-2 text-right">{l.quantite}</td>
								<td class="border border-black px-3 py-2 text-right">{amountFormat.format(l.prixUnitaire)}</td>
							</tr>
						{/each}
					</tbody>
					<tfoot>
						<tr class="font-bold">
							<td class="border border-black px-3 py-2 text-right" colspan="2">Total à payer</td>
							<td class="border border-black px-3 py-2 text-right">{amountFormat.format(f.total)}</td>
						</tr>
					</tfoot>
				</table>
			</div>
		{:else if data.erreurLecture}
			<p class="mb-6 border-4 border-black bg-red-600 px-4 py-3 text-sm font-bold text-white">
				Le fichier UBL est illisible ({data.erreurLecture}) : renseigne la facture à partir du PDF.
			</p>
		{:else}
			<p class="mb-6 border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">
				Ce mail ne contenait pas d'UBL lisible : la facture est à renseigner à partir du PDF.
			</p>
		{/if}
	</section>

	<section class="w-full lg:w-1/3">
		<h2 class={h2}>Pièces</h2>
		{#if d.pdfNom || d.ublNom}
			<ul class="mb-6 space-y-1 border border-black p-4 text-sm">
				{#if d.pdfNom}<li><a href="/compta/reception/{d.id}/pdf" class="break-all">{d.pdfNom}</a></li>{/if}
				{#if d.ublNom}<li><a href="/compta/reception/{d.id}/ubl" class="break-all">{d.ublNom}</a></li>{/if}
				{#if !d.pdfNom && f?.pdfIntegre}<li class="text-gray-600">PDF intégré à l'UBL (conservé à l'import)</li>{/if}
			</ul>
		{:else}
			<p class="mb-6 border border-black bg-gray-100 px-4 py-3 text-sm text-gray-600">Aucune pièce retenue dans ce mail.</p>
		{/if}

		{#if d.statut === 'importe'}
			<h2 class={h2}>Importée</h2>
			<p class="border border-black p-4 text-sm">
				{#if d.factureId}<a href="/compta/factures/{d.factureId}" class="font-bold">Voir la facture</a>{:else}Facture supprimée depuis.{/if}
				<span class="block text-gray-600">par {d.traitePar}{d.traiteLe ? `, le ${dateTimeFormat.format(d.traiteLe)}` : ''}</span>
			</p>
		{:else if d.statut === 'ignore'}
			<h2 class={h2}>Écartée</h2>
			<div class="border border-black p-4 text-sm">
				<p class="mb-4 text-gray-600">par {d.traitePar}{d.traiteLe ? `, le ${dateTimeFormat.format(d.traiteLe)}` : ''}</p>
				<form method="POST" action="?/retablir" use:enhance={busy((b) => (restoring = b))}>
					<button type="submit" disabled={restoring} class="btn-primary px-4 py-2 text-sm disabled:opacity-50">
						{restoring ? 'Remise…' : 'Remettre à valider'}
					</button>
				</form>
			</div>
		{:else}
			<h2 class={h2}>Validation</h2>
			<div class="border border-black p-4 text-sm">
				<form method="POST" action="?/importer" use:enhance={busy((b) => (importing = b))}>
					{#if f}
						<label class={labelClass} for="tiersId">Fournisseur</label>
						<div class="mb-4">
							<TiersPicker
								id="tiersId"
								name="tiersId"
								tiers={fournisseurs.filter((t) => t.id !== data.fournisseurConnu?.id)}
								vide={aucunFournisseur}
								sansChoix={data.fournisseurConnu ? `${data.fournisseurConnu.nom} (d'après l'UBL)` : `créer « ${f.fournisseur.nom} »`}
							/>
						</div>
					{:else}
						<!-- No UBL, or an unreadable one: the invoice is typed from the PDF. -->
						<label class={labelClass} for="tiersId">Fournisseur</label>
						<div class="mb-4"><TiersPicker id="tiersId" name="tiersId" tiers={fournisseurs} vide={aucunFournisseur} /></div>
						<label class={labelClass} for="numero">Numéro de la facture</label>
						<input id="numero" name="numero" type="text" required class="{inputClass} mb-4" />
						<div class="mb-4 grid grid-cols-1 gap-4 md:grid-cols-2">
							<div>
								<label class={labelClass} for="dateEmission">Date</label>
								<input id="dateEmission" name="dateEmission" type="date" required class={inputClass} />
							</div>
							<div>
								<label class={labelClass} for="dateEcheance">
									Échéance <span class="text-xs font-normal normal-case">(optionnel)</span>
								</label>
								<input id="dateEcheance" name="dateEcheance" type="date" class={inputClass} />
							</div>
						</div>
						<label class={labelClass} for="ligne_libelle">Libellé</label>
						<input id="ligne_libelle" name="ligne_libelle" type="text" required class="{inputClass} mb-4" />
						<input type="hidden" name="ligne_quantite" value="1" />
						<label class={labelClass} for="ligne_prix">Montant à payer (TVAC)</label>
						<input id="ligne_prix" name="ligne_prix" type="text" inputmode="decimal" required placeholder="0,00" class="{inputClass} mb-4" />
					{/if}

					{#if data.doublonFactureId}
						<p class="mb-2 font-bold text-orange-700">
							Cette facture est <a href="/compta/factures/{data.doublonFactureId}">déjà enregistrée</a>.
						</p>
						<label class="mb-4 flex cursor-pointer items-start gap-2 text-sm">
							<input type="checkbox" name="doublonAccepte" required class="mt-1" />
							L'importer quand même, en double.
						</label>
					{/if}
					{#if !v.verifie}
						<p class="mb-2 font-bold text-orange-700">L'origine de ce mail n'est pas prouvée.</p>
						<label class="mb-4 flex cursor-pointer items-start gap-2 text-sm">
							<input type="checkbox" name="origineConfirmee" required class="mt-1" />
							J'ai vérifié moi-même, auprès du fournisseur ou sur Doccle, que cette facture est authentique.
						</label>
					{/if}

					<button type="submit" disabled={enCours} class="btn-primary w-full px-4 py-2 text-sm disabled:opacity-50">
						{importing ? 'Import…' : 'Importer dans les factures reçues'}
					</button>
				</form>
				<form method="POST" action="?/ecarter" class="mt-4 border-t border-black pt-4" use:enhance={busy((b) => (discarding = b))}>
					<button type="submit" disabled={enCours} class="text-xs font-bold uppercase underline disabled:opacity-50">
						{discarding ? 'Écartement…' : 'Écarter'}
					</button>
				</form>
			</div>
		{/if}
	</section>
</div>
