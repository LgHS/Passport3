import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Second build, run after the app's: the one-shot Dolibarr switch-over as a plain Node script,
// build/reprise-dolibarr.js (see src/lib/server/compta/repriseDolibarr.ts). No SvelteKit here, so
// its $lib and $env/$app imports are pointed at the sources and at stand-ins reading process.env;
// npm dependencies stay external, the image's production node_modules provides them.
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
		ssr: path('./src/lib/server/compta/repriseDolibarr.ts'),
		outDir: 'build',
		emptyOutDir: false,
		target: 'node22',
		rollupOptions: { output: { entryFileNames: 'reprise-dolibarr.js', format: 'es' } }
	}
});
