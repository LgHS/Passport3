import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Second build, run after the app's: the compta's one-shot commands as plain Node scripts —
// build/reprise-dolibarr.js (src/lib/server/compta/repriseDolibarr.ts) and build/synchro-comptes.js
// (synchroComptesCli.ts). No SvelteKit here, so their $lib and $env/$app imports are pointed at the
// sources and at stand-ins reading process.env; npm dependencies stay external, the image's
// production node_modules provides them.
const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
	resolve: {
		alias: {
			$lib: path('./src/lib'),
			'$env/dynamic/private': path('./scripts/reprise/env.ts'),
			'$env/dynamic/public': path('./scripts/reprise/env.ts'),
			'$app/environment': path('./scripts/reprise/app-environment.ts')
		}
	},
	build: {
		ssr: true,
		outDir: 'build',
		emptyOutDir: false,
		target: 'node22',
		rollupOptions: {
			input: {
				'reprise-dolibarr': path('./src/lib/server/compta/repriseDolibarr.ts'),
				'synchro-comptes': path('./src/lib/server/compta/synchroComptesCli.ts')
			},
			// Code both scripts share goes under build/cli/, away from SvelteKit's own output.
			output: { entryFileNames: '[name].js', chunkFileNames: 'cli/[name]-[hash].js', format: 'es' }
		}
	}
});
