// Pages render in the browser only — there is no SEO surface to serve.
//
// This is not the same as having no server. `src/routes/api/` runs on
// `adapter-node`, because every upstream the terminal reads answers without a
// key but without CORS headers too, so the browser cannot call them directly.
// Nothing is simulated; see the adapter note in vite.config.ts.
export const ssr = false;
export const prerender = false;
