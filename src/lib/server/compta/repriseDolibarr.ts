// One-shot switch from Dolibarr, run from the command line rather than a page: it happens once,
// at the switch-over (docs/compta.md, "Migration depuis Dolibarr › Bascule"), and nobody should
// find an "import" button in the treasury menu afterwards.
//
// Built next to the app as build/reprise-dolibarr.js (vite.reprise.config.ts) and run inside the
// Passport container, which already has the database, the Dolibarr and Authentik settings and the
// data volume the invoice PDFs are archived to:
//   docker compose exec passport3 node build/reprise-dolibarr.js              simulation, nothing written
//   docker compose exec passport3 node build/reprise-dolibarr.js --appliquer  the import itself
//   docker compose exec passport3 node build/reprise-dolibarr.js --controler  compare, nothing written
import { closeDb } from '$lib/server/db';
import { logAuditEvent } from '$lib/server/auditLog';
import { importDolibarr, type ImportReport } from './importDolibarr';
import { controlerImport, type RapportControle } from './controleDolibarr';

const ACTOR = { sub: 'system:repriseDolibarr', label: 'Reprise Dolibarr (ligne de commande)' };

function afficherImport(r: ImportReport): void {
	console.log(r.dryRun ? '\nSimulation — rien n’a été écrit.\n' : '\nImport appliqué.\n');
	for (const [label, c] of [
		['Tiers', r.tiers],
		['Liens', r.liens],
		['Cotisations', r.cotisations],
		['Factures', r.factures],
		['Comptes', r.comptes],
		['Écritures bancaires', r.mouvements]
	] as const) {
		console.log(`  ${label.padEnd(20)} ${c.created} créé(s), ${c.updated} mis à jour`);
	}
	console.log(`  ${'Comptes Authentik'.padEnd(20)} ${r.authentikLinked} lié(s) par email`);
	console.log(`  ${'PDF archivés'.padEnd(20)} ${r.pdfs}${r.dryRun ? ' (seulement à l’application)' : ''}`);
	if (r.warnings.length > 0) {
		console.log(`\nAvertissements (${r.warnings.length}) :`);
		for (const w of r.warnings) console.log(`  - ${w}`);
	}
}

function afficherControle(c: RapportControle): void {
	console.log(`\nContrôle — ${c.ecarts.length === 0 ? 'aucun écart' : `${c.ecarts.length} écart(s)`}\n`);
	for (const l of c.lignes) {
		console.log(`  ${l.ok ? 'OK    ' : 'ÉCART '} ${l.domaine.padEnd(24)} Dolibarr ${l.dolibarr.padStart(14)}   Passport ${l.passport.padStart(14)}`);
	}
	if (c.ecarts.length > 0) {
		console.log('\nÀ vérifier :');
		for (const e of c.ecarts) console.log(`  - ${e.domaine} — ${e.detail}`);
	}
}

async function main(args: string[]): Promise<number> {
	const inconnus = args.filter((a) => a !== '--appliquer' && a !== '--controler');
	if (inconnus.length > 0 || (args.includes('--appliquer') && args.includes('--controler'))) {
		console.error('Usage : node build/reprise-dolibarr.js [--appliquer | --controler]');
		return 2;
	}

	if (args.includes('--controler')) {
		const controle = await controlerImport();
		afficherControle(controle);
		return controle.ecarts.length === 0 ? 0 : 1;
	}

	const appliquer = args.includes('--appliquer');
	const report = await importDolibarr(!appliquer);
	if (appliquer) {
		await logAuditEvent(ACTOR, 'admin', 'compta.import.dolibarr', {}, {
			tiers: report.tiers,
			liens: report.liens,
			cotisations: report.cotisations,
			authentikLinked: report.authentikLinked,
			warnings: report.warnings.length
		});
	}
	afficherImport(report);
	if (!appliquer) console.log('\nPour écrire dans la base : --appliquer. Puis : --controler.');
	return 0;
}

main(process.argv.slice(2))
	.catch((err) => {
		console.error(`\nÉchec — ${(err as Error).message}`);
		return 1;
	})
	.then(async (code) => {
		await closeDb();
		process.exit(code);
	});
