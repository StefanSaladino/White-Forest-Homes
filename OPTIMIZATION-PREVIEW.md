# White Forest Homes — optimization preview

Approval required before any production merge. Baseline: c71f2db48384a4a782f8447a04cc1d479798e666 (main).
No visible copy, photo content, source HTML, CSS, JS, layouts, animation timings, public page URLs, security headers, redirects, form configuration or consent settings are changed.

## Build changes
- esbuild 0.27.7, pinned with integrity-checked lockfile; production dependency because Netlify omits dev dependencies.
- Contiguous CSS runs bundled in source order; whitespace-only minification of CSS and individual JS files. No aggressive identifier/syntax optimization.
- SHA-256 content-addressed copies in /optimized/ with one-year immutable browser cache. Images are copied byte-for-byte; original public assets stay available with their existing cache policy. HTML and manifest revalidate.
- Generated HTML links directly to canonical homepage /; sitemap removes ignored priority/changefreq fields. No invented lastmod dates, metadata or schema changes.
- Build validates body markup (excluding URL attributes), immutable content hashes, original image bytes, HTML references, titles, descriptions, H1s, alt attributes, sitemap canonical consistency, legacy redirects and form markup. Existing form tests still run.

## Local / preview acceptance
Run npm ci, npm run validate, npm run check:js, npm run build:netlify, and npm run test:browser. For preview the actual dist output must be tested, not only the source site. Compare baseline and optimized dist at mobile/tablet/desktop with identical viewport, consent state and loader state; check screenshots and visible text after images load. Verify loader first/repeat behavior, mobile navigation, all galleries and full-size lightbox, consent, form markup and simulated POST (do not send a real customer lead from a preview), nested 404, redirects, CSP, canonical URLs and preview noindex. Verify /optimized/ responses have immutable cache and HTML/manifest revalidate; warm browser visit should not refetch fresh optimized files. Check that changing an asset changes its content-addressed URL. No claim of measured credit savings without hosted data.
