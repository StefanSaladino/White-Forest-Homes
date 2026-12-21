/**
 * Build-only optimization. Source pages, CSS, JS and photo bytes are untouched.
 * All immutable assets live under a separate URL namespace. Original asset
 * URLs remain available for crawlers, social cards and previously shared links.
 */
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { join, basename, extname } from "node:path";
import assert from "node:assert/strict";
import { transform } from "esbuild";

const digest = bytes => createHash("sha256").update(bytes).digest("hex").slice(0, 20);
const localImage = /(^|[\s,])\/?assets\/images\/([A-Za-z0-9_.-]+)(?=[#?\s,]|$)/g;
const sourceCss = /<link rel="stylesheet" href="(assets\/css\/src\/[^"]+)">/g;
const sourceCssGroup = /<link rel="stylesheet" href="assets\/css\/src\/[^"]+">(?:\s*<link rel="stylesheet" href="assets\/css\/src\/[^"]+">)*/g;
const cleanPath = path => path.split(/[?#]/)[0];

export async function optimizeNetlify(dist, htmlFiles) {
  const output = join(dist, "optimized");
  await mkdir(output, { recursive: true });
  const images = new Map(), scripts = new Map(), styles = new Map(), emitted = new Map();
  const stats = { cssBefore: 0, cssAfter: 0, jsBefore: 0, jsAfter: 0 };
  async function emit(name, bytes) {
    const ext = extname(name), stem = basename(name, ext);
    const filename = stem + "." + digest(bytes) + ext;
    const url = "/optimized/" + filename;
    if (!emitted.has(url)) {
      await writeFile(join(output, filename), bytes);
      emitted.set(url, digest(bytes));
    }
    return url;
  }
  for (const item of await readdir(join(dist, "assets/images"), { withFileTypes: true })) {
    if (!item.isFile() || !/\.(?:webp|png|jpe?g|svg|avif|gif|ico)$/i.test(item.name)) continue;
    const bytes = await readFile(join(dist, "assets/images", item.name));
    images.set(item.name, await emit(item.name, bytes));
  }
  function imageURL(name) {
    assert(images.has(name), "Unmapped image: " + name);
    return images.get(name);
  }
  function imageRefs(value) {
    return value.replace(localImage, (_, prefix, name) => prefix + imageURL(name));
  }
  async function minify(code, loader, sourcefile) {
    // Whitespace-only minification: do not mangle identifiers, fold expressions,
    // reorder CSS declarations, lower language features or combine JS scripts.
    const result = await transform(code, {
      loader, sourcefile, target: "esnext", charset: "utf8",
      minifyWhitespace: true, minifyIdentifiers: false, minifySyntax: false,
      legalComments: "inline"
    });
    for (const warning of result.warnings) console.warn(sourcefile + ": " + warning.text);
    return result.code;
  }
  async function css(paths) {
    const key = paths.join("|");
    if (styles.has(key)) return styles.get(key);
    const parts = await Promise.all(paths.map(async path => {
      const code = await readFile(join(dist, cleanPath(path)), "utf8");
      // The approved stylesheets have no imports or URL dependencies. Fail
      // safely if future CSS introduces one; resolve it before bundling.
      assert(!/@import\b|@charset\b|url\s*\(/i.test(code), "CSS needs URL/import handling: " + path);
      return code;
    }));
    const original = parts.join("\n");
    const optimized = await minify(original, "css", paths.join(", "));
    const url = await emit(paths.length === 1 && paths[0].includes("no-js.css") ? "no-js.css" : "styles.css", optimized);
    stats.cssBefore += Buffer.byteLength(original);
    stats.cssAfter += Buffer.byteLength(optimized);
    styles.set(key, url);
    return url;
  }
  async function js(path) {
    const key = cleanPath(path);
    if (scripts.has(key)) return scripts.get(key);
    const original = await readFile(join(dist, key), "utf8");
    // The intro template includes a literal logo path. Preserve the image bytes
    // and route it to the same content-addressed URL used by the page.
    const rewritten = original.replace(/(["'])\/?assets\/images\/([A-Za-z0-9_.-]+)(?=["'#?])/g,
      (_, quote, name) => quote + imageURL(name));
    const optimized = await minify(rewritten, "js", key);
    const url = await emit(basename(key), optimized);
    stats.jsBefore += Buffer.byteLength(original);
    stats.jsAfter += Buffer.byteLength(optimized);
    scripts.set(key, url);
    return url;
  }
  async function replaceAsync(str, regex, fn) {
    const matches = [...str.matchAll(regex)];
    let result = "", offset = 0;
    for (const match of matches) {
      result += str.slice(offset, match.index) + await fn(match);
      offset = match.index + match[0].length;
    }
    return result + str.slice(offset);
  }
  for (const file of htmlFiles) {
    const path = join(dist, file);
    const original = await readFile(path, "utf8");
    // Contiguous stylesheet runs only, preserving the exact link order and
    // the position of intervening deferred scripts/conditional stylesheets.
    let html = await replaceAsync(original, sourceCssGroup, async match => {
      const paths = [...match[0].matchAll(sourceCss)].map(m => m[1]);
      return '<link rel="stylesheet" href="' + await css(paths) + '">';
    });
    html = await replaceAsync(html, /<link rel="stylesheet" href="(assets\/css\/no-js\.css[^"]*)">/g,
      async m => '<link rel="stylesheet" href="' + await css([m[1]]) + '">');
    html = await replaceAsync(html, /(<script\b[^>]*\bsrc=")(assets\/js\/[^"]+)(")/g,
      async m => m[1] + await js(m[2]) + m[3]);
    // Rewrite only local image attributes in tags. Keep metadata, JSON-LD,
    // filenames used externally, visible text and all other attributes intact.
    html = html.replace(/<(?:img|source|use|link)\b[^>]*>/g, tag =>
      tag.replace(/\b(src|srcset|href)="([^"]*)"/g, (_, attr, value) =>
        attr + '="' + imageRefs(value) + '"'));
    // The public homepage is already canonical at /. Do not change its label.
    html = html.replace(/(<a\b[^>]*\bhref=")index\.html(")/g, "$1/$2");
    assert(!/<link rel="stylesheet" href="assets\/css\/(?:src\/|no-js\.css)/.test(html), "Unoptimized stylesheet: " + file);
    assert(!/<script\b[^>]*\bsrc="assets\/js\//.test(html), "Unoptimized script: " + file);
    // Rendered body markup may differ only in approved asset paths/home href.
    const normalizedBody = value => (value.match(/<body\b[\s\S]*?<\/body>/i)?.[0] || "")
      .replace(/\b(src|srcset|href)="[^"]*"/g, "$1=\"[reference]\"");
    assert.equal(normalizedBody(html), normalizedBody(original), "Unexpected body markup change: " + file);
    await writeFile(path, html);
  }
  const manifestPath = join(dist, "site.webmanifest");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  for (const icon of manifest.icons || []) icon.src = imageRefs(icon.src);
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

  for (const [url, hash] of emitted) {
    const bytes = await readFile(join(output, basename(url)));
    assert.equal(digest(bytes), hash, "Asset hash mismatch " + url);
  }
  for (const [name, url] of images) {
    assert.deepEqual(await readFile(join(output, basename(url))),
      await readFile(join(dist, "assets/images", name)), "Image bytes changed: " + name);
  }
  console.log("Optimization: " + JSON.stringify({ ...stats, cssBundles: styles.size,
    jsFiles: scripts.size, imageFiles: images.size, immutableFiles: emitted.size }));
}
