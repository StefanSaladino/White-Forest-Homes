/**
 * Netlify packaging and build-time asset optimization. Only public HTML, assets, and routing/
 * discovery files enter dist. Source notes, npm metadata and scripts stay out.
 */
import { access, cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { optimizeNetlify } from "./optimize-netlify.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = join(root, "dist");
const publicFiles = ["_headers", "_redirects", "robots.txt", "sitemap.xml", "site.webmanifest", "llms.txt"];
const htmlFiles = (await readdir(root)).filter(name => name.endsWith(".html"));
assert(htmlFiles.includes("index.html") && htmlFiles.includes("404.html") && htmlFiles.includes("contact.html"));
await rm(dist, { recursive: true, force: true });
await mkdir(dist);
await cp(join(root, "assets"), join(dist, "assets"), {
  recursive: true,
  filter: source => !/\.(?:md|txt|map)$/i.test(source) && !/(?:^|[\\/])(?:styles\.v1\.css|script\.v1\.js|tracking-config\.v1\.js)$/.test(source)
});
for (const file of publicFiles) await cp(join(root, file), join(dist, file));

for (const file of htmlFiles) {
  let html = await readFile(join(root, file), "utf8");
  if (file === "404.html") {
    // The GitHub Pages preview uses a document.write base. A static base
    // works even with scripts disabled and on nested missing Netlify URLs.
    const old = /<script>document\.write\('<base href="[\s\S]*?<\/script>/;
    assert(old.test(html), "404 preview base changed; review the Netlify transform");
    html = html.replace(old, '<base href="/">');
  }
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    assert(/\bsrc=|type="application\/ld\+json"/i.test(match[1]), file + ": executable inline script is incompatible with CSP");
  }
  assert(!/\sstyle\s*=|\son[a-z]+\s*=\s*"/i.test(html), file + ": inline style or event handler is incompatible with CSP");
  assert(!/https?:\/\/[^"\s]*github\.io/i.test(html), file + ": preview URL in published HTML");
  await writeFile(join(dist, file), html);
}

await optimizeNetlify(dist, htmlFiles);

const redirects = (await readFile(join(dist, "_redirects"), "utf8")).split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith("#"));
assert.equal(redirects.at(-1), "/* /404.html 404", "404 fallback must be last");
const seen = new Set();
for (const rule of redirects) {
  const [from, to, status] = rule.split(/\s+/);
  assert(!seen.has(from), "Duplicate redirect: " + from);
  seen.add(from);
  assert(["301!", "301", "404"].includes(status), "Unexpected redirect status: " + rule);
  const [target, fragment] = to.split("#");
  const targetPath = target === "/" ? "index.html" : target.slice(1);
  await access(join(dist, targetPath));
  if (fragment) assert((await readFile(join(dist, targetPath), "utf8")).includes('id="' + fragment + '"'), "Missing redirect anchor: " + to);
}

for (const file of htmlFiles) {
  const html = await readFile(join(dist, file), "utf8");
  const markup = html.replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, "$1</script>");
  const refs = [...markup.matchAll(/\b(?:href|src)="([^"]+)"/gi)].map(m => m[1]);
  for (const match of markup.matchAll(/\bsrcset="([^"]+)"/gi)) {
    refs.push(...match[1].split(",").map(item => item.trim().split(/\s+/)[0]));
  }
  for (const ref of refs) {
    if (/^(?:https?:|mailto:|tel:|data:|#|\/\/)/i.test(ref)) continue;
    const path = ref.split(/[?#]/)[0].replace(/^\//, "");
    if (path) await access(join(dist, path)).catch(() => { throw new Error(file + ": missing public reference " + ref); });
  }
}

const form = await readFile(join(dist, "contact.html"), "utf8");
assert(/<form\b[^>]*name="project-inquiry"[^>]*method="POST"[^>]*action="\/thank-you\.html"[^>]*data-netlify="true"[^>]*netlify-honeypot="bot-field"/i.test(form), "Netlify inquiry form declaration missing");
assert(form.includes('name="form-name" value="project-inquiry"') && form.includes('name="bot-field"'), "Netlify form fields missing");
const sitemap = await readFile(join(dist, "sitemap.xml"), "utf8");
const seoTitles = new Set();
const seoCanonicals = new Set();
for (const match of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
  const url = new URL(match[1]);
  assert.equal(url.origin, "https://www.whiteforesthomes.com");
  const html = await readFile(join(dist, url.pathname === "/" ? "index.html" : url.pathname.slice(1)), "utf8");
  assert(!/name="robots" content="noindex/i.test(html), "Non-indexable page in sitemap: " + url.href);
  assert(html.includes('rel="canonical" href="' + url.href + '"'), "Sitemap/canonical mismatch: " + url.href);
  const title = html.match(/<title>([^<]+)<\/title>/i)?.[1];
  assert(title && !seoTitles.has(title), "Missing or duplicate title: " + url.href);
  seoTitles.add(title);
  assert(!seoCanonicals.has(url.href), "Duplicate sitemap URL: " + url.href);
  seoCanonicals.add(url.href);
  assert(/<meta name="description" content="[^"]+"/i.test(html), "Missing description: " + url.href);
  assert.equal((html.match(/<h1\b/gi) || []).length, 1, "Expected one H1: " + url.href);
  assert(!/<a\b[^>]*href="index\.html"/i.test(html), "Noncanonical homepage link: " + url.href);
  for (const img of html.matchAll(/<img\b[^>]*>/gi)) assert(/\balt="[^"]*"/i.test(img[0]), "Missing image alt: " + url.href);
}

// Only the production deploy should be indexable; protect branch/PR previews.
if (process.env.CONTEXT && process.env.CONTEXT !== "production") {
  const headers = await readFile(join(dist, "_headers"), "utf8");
  await writeFile(join(dist, "_headers"), headers.replace("/*\n", "/*\n  X-Robots-Tag: noindex, nofollow\n"));
}
console.log("Netlify package validated: " + htmlFiles.length + " HTML files, " + redirects.length + " routing rules, public links, form and sitemap.");
