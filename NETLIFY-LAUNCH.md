# Netlify launch — White Forest Homes & Renovations

## Build and deploy
- Import this repository and choose `main` as the production branch.
- Build command: `node --test scripts/test-netlify-form.mjs && node scripts/build-netlify.mjs`; publish: `dist`; base: repository root. Node 22 is configured in netlify.toml. Do not override these with old UI settings.
- The build checks public references, legacy redirect destinations, CSP-compatible markup, Netlify form markup and canonical sitemap URLs. Existing source/browser checks remain available via npm scripts.
- Netlify post-processing: Pretty URLs must remain off. Do not add a single-page application fallback or automatic script injection.

## Domain
- Existing canonical URL is https://www.whiteforesthomes.com/. Verify this is the intended primary domain and add the apex alias in Netlify. Netlify handles HTTPS and primary-domain redirects after both names are attached.
- Keep Looka/existing DNS nameservers and all MX, SPF, DKIM, DMARC and verification records intact. Change only the web records required by the Netlify domain setup instructions. Do not enable Netlify DNS just to connect the site.
- Wait for DNS/HTTPS verification, then verify both apex and www resolve to the primary URL. HSTS is host-only until every subdomain is verified HTTPS-capable.

## Forms and measurement
- Enable Netlify Forms detection before deployment; redeploy if enabled afterward. Confirm project-inquiry is detected, set submission email notification to the approved recipient, and send a test from the hosted site. Verify the thank-you page, recorded submission and delivered email. The `bot-field` honeypot is retained using the same field name as the David Colavita form. Normal autofill attributes are unchanged. The JS submission posts URL-encoded form data to `/`; native POST to `/thank-you.html` remains available without JS. Check verified/spam submissions and retention; honeypot rejections may not be listed.
- GA4/Google Ads identifiers are placeholders. Set actual IDs in assets/js/tracking-config.v2.js before running ads. Test opt-in and rejection, Google Tag Assistant, and a completed form conversion. Additional Google endpoints may be required for features/regions; do not use unsafe-inline or unsafe-eval.
- Do not treat the client-side thank-you/session marker as proof of a server-verified conversion.

## Hosted smoke tests
- Check /, /projects.html, /services.html, /contact.html, /robots.txt and /sitemap.xml return 200.
- Verify each known legacy route sends 301 to its intended destination, campaign query strings survive, and an unknown nested URL returns 404 with working styling and navigation.
- Inspect actual response headers on homepage, HTML and assets; ensure no CSP console errors, mixed content or unexpected redirects. Test mobile, gallery, loader, consent, contact form, and direct contact links.
- Verify preview/branch deploys have X-Robots-Tag noindex. Confirm production is indexable, then submit the sitemap to Search Console.
- Export legacy URLs from the previous host or Search Console and add any additional redirects before changing DNS. The repository's known legacy URLs are covered; a complete old-host URL inventory is not available here.
