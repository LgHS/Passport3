import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireTresorierUser } from '$lib/server/auth';
import { getDb } from '$lib/server/db';
import { attachPdf, createFacture, FactureError } from '$lib/server/compta/factures';
import { enregistrerFactureUbl, factureRecueExistante, tiersPourFournisseur } from '$lib/server/compta/fournisseurs';
import { parseUbl, UblError } from '$lib/server/compta/ubl';
import { documentEnPdf, DocumentError } from '$lib/server/compta/documentEnPdf';
import { echoFactureForm, factureInputFromForm } from '$lib/server/compta/factureValidation';
import { getTiers, listTiers, tiersDisplayName } from '$lib/server/compta/tiers';
import { logAuditEvent } from '$lib/server/auditLog';
import { acteurDe, journaliser } from '$lib/server/compta/factureJournal';
import { vueFacture } from '$lib/server/compta/auditVues';

// 10 MB — a scanned supplier invoice, not a photo archive.
const MAX_PDF_BYTES = 10 * 1024 * 1024;

export const load: PageServerLoad = async ({ url }) => {
	const tiers = await listTiers({ actifOnly: true });
	return {
		tiers: tiers.map((t) => ({ id: t.id, nom: tiersDisplayName(t), nature: t.nature, numeroEntreprise: t.numeroEntreprise, estClient: t.estClient, estFournisseur: t.estFournisseur })),
		// /compta/tiers/[id] links here with the tiers preselected.
		preselectedTiersId: url.searchParams.get('tiers') ?? null
	};
};

export const actions: Actions = {
	// A received invoice straight from the supplier's UBL file: the tiers is matched or created,
	// the invoice registered with its lines, and the file (plus any embedded PDF) kept.
	importerUbl: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const acteur = acteurDe(tresorier);
		const formData = await request.formData();
		const file = formData.get('ubl');
		if (!(file instanceof File) || file.size === 0) return fail(400, { error: 'Choisis un fichier UBL (.xml).' });
		if (file.size > MAX_PDF_BYTES) return fail(400, { error: 'Fichier trop volumineux (10 Mo max).' });
		const bytes = Buffer.from(await file.arrayBuffer());

		let lu;
		try {
			lu = parseUbl(bytes.toString('utf8'));
		} catch (err) {
			if (err instanceof UblError) return fail(400, { error: err.message });
			throw err;
		}
		const tiersId = await tiersPourFournisseur(lu.fournisseur, acteur);
		const existante = await factureRecueExistante(tiersId, lu.numero);
		if (existante) {
			return fail(400, { error: `La facture ${lu.numero} de ce fournisseur est déjà enregistrée.`, existante });
		}
		let facture;
		try {
			facture = await enregistrerFactureUbl(lu, tiersId, { ubl: bytes, pdf: null }, acteur);
		} catch (err) {
			if (err instanceof FactureError) return fail(400, { error: err.message });
			throw err;
		}
		// A supplier is a company, never a member's account: no target.
		await logAuditEvent(acteur, 'admin', 'compta.facture.importUbl', {}, {
			factureId: facture.id,
			tiersId: facture.tiersId,
			numero: facture.numero
		});
		redirect(303, `/compta/factures/${facture.id}`);
	},

	create: async ({ request, locals }) => {
		const tresorier = requireTresorierUser(locals);
		const acteur = acteurDe(tresorier);
		const formData = await request.formData();
		const parsed = factureInputFromForm(formData);
		if (!parsed.ok) return fail(400, { error: parsed.error, ...echoFactureForm(formData) });

		const fichier = formData.get('pdf');
		const pdf = parsed.input.sens === 'recue' && fichier instanceof File && fichier.size > 0 ? fichier : null;
		if (pdf && pdf.size > MAX_PDF_BYTES) return fail(400, { error: 'Fichier trop volumineux (10 Mo max).', ...echoFactureForm(formData) });
		let pdfBytes: Buffer | null = null;
		if (pdf) {
			// A photo or a scan becomes a PDF here: stored invoices are always PDFs.
			try {
				pdfBytes = await documentEnPdf(Buffer.from(await pdf.arrayBuffer()), pdf.name);
			} catch (err) {
				if (err instanceof DocumentError) return fail(400, { error: err.message, ...echoFactureForm(formData) });
				throw err;
			}
		}

		let facture;
		try {
			// The invoice and the document it transcribes go in together, or not at all.
			const sql = await getDb();
			facture = await sql.begin(async (tx) => {
				const f = await createFacture(parsed.input, 'facture', null, tx);
				if (pdfBytes) await attachPdf(f.id, pdfBytes, tx);
				return f;
			});
		} catch (err) {
			if (err instanceof FactureError) return fail(400, { error: err.message, ...echoFactureForm(formData) });
			throw err;
		}
		await journaliser(facture.id, acteur, 'creee', { via: 'saisie' });
		const tiers = await getTiers(facture.tiersId);
		await logAuditEvent(acteur, 'admin', 'compta.facture.create', tiers?.authentikPk ? { pk: tiers.authentikPk } : {}, {
			factureId: facture.id,
			sens: facture.sens === 'emise' ? 'émise' : 'reçue',
			...vueFacture(facture, facture.tiers.nom)
		});
		redirect(303, `/compta/factures/${facture.id}`);
	}
};
