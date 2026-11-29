// The first sync with Authentik, from the command line: run once when the compta goes live, like
// the Dolibarr import (docs/compta.md, "Bascule"). Built as build/synchro-comptes.js
// (vite.reprise.config.ts) and run inside the Passport container:
//   docker compose exec passport3 node build/synchro-comptes.js
// Safe to run again: an account that already has its tiers is left as it is.
import { closeDb } from '$lib/server/db';
import { synchroniserComptes } from './synchroComptes';

async function main(): Promise<number> {
	const r = await synchroniserComptes();
	console.log(`\n${r.comptes} compte(s) Authentik actif(s) : ${r.crees.length} tiers créé(s), ${r.existants} déjà là, ${r.ignores} ignoré(s).`);
	if (r.crees.length > 0) {
		console.log('\nCréés :');
		for (const nom of r.crees) console.log(`  - ${nom}`);
	}
	if (r.erreurs.length > 0) {
		console.log(`\nErreurs (${r.erreurs.length}) :`);
		for (const e of r.erreurs) console.log(`  - ${e}`);
	}
	return r.erreurs.length === 0 ? 0 : 1;
}

main()
	.catch((err) => {
		console.error(`\nÉchec — ${(err as Error).message}`);
		return 1;
	})
	.then(async (code) => {
		await closeDb();
		process.exit(code);
	});
