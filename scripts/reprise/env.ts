// Stands in for SvelteKit's $env/dynamic/* in the command-line build (vite.reprise.config.ts): the
// same variables, read from the process environment the container already has.
export const env: Record<string, string | undefined> = process.env;
