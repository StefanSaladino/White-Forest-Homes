/**
 * Dependency-free static-site validation.
 * Checks internal file references, required SEO tags, one H1 per page,
 * JSON-LD parsing, image dimensions and explicit TODO coverage.
 */
import { access, readdir, readFile } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const htmlFiles = (await readdir(root)).filter((file) => extname(file) === ".html");
const failures = [];
const warnings = [];
const titles = new Map();
const canonicalURLs = new Set();
const documents = new Map(await Promise.all(htmlFiles.map(async (file) => [file, await readFile(join(root, file), "utf8")])));

const expectedStylesheets = [
  "assets/css/src/tokens.css?v=3",
  "assets/css/src/base/foundations.css?v=4",
  "assets/css/src/base/global.css?v=6",
  "assets/css/src/components/navigation.css?v=6",
  "assets/css/src/components/heroes.css?v=3",
  "assets/css/src/pages/home.css?v=3",
  "assets/css/src/pages/projects.css?v=3",
  "assets/css/src/pages/services.css?v=3",
  "assets/css/src/pages/process-about.css?v=3",
  "assets/css/src/pages/contact.css?v=3",
  "assets/css/src/components/cta-footer.css?v=3",
  "assets/css/src/components/consent.css?v=4",
  "assets/css/src/pages/utility-pages.css?v=4",
  "assets/css/src/components/animations.css?v=6",
  "assets/css/src/responsive/tablet.css?v=3",
  "assets/css/src/responsive/desktop.css?v=5",
  "assets/css/src/pages/real-work.css?v=10",
  "assets/css/src/pages/editorial-review.css?v=4",
];

function matches(text, expression) {
  return [...text.matchAll(expression)];
}

const photoLedPages = new Set(["index.html", "projects.html", "services.html", "process.html"]);
const projectPages = new Map(Object.entries({
  "church": "church-kitchen.html",
  "full-house": "full-house-renovation.html",
  "custom-home": "custom-home-case-study.html"
}));
const showcasePages = new Set(["projects.html", ...projectPages.values()]);
for (const file of projectPages.values()) photoLedPages.add(file);
const redirects = new Set();

for (const file of htmlFiles) {
  const path = join(root, file);
  const html = await readFile(path, "utf8");
  const redirect = html.match(/<meta name="redirect-target" content="([^"]+)">/)?.[1];
  if (redirect) {
    redirects.add(file);
    const [page, fragment] = redirect.split("#");
    if (!photoLedPages.has(page) || !documents.get(page)?.includes(`id="${fragment}"`)) {
      failures.push(`${file}: missing redirect destination ${redirect}`);
    }
    if (!html.includes('content="noindex, follow"') || !html.includes(`href="${redirect}"`)) {
      failures.push(`${file}: legacy redirect requires noindex and a fallback link`);
    }
    continue;
  }

  const markup = html.replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, "$1</script>");

  const requiredPatterns = [
    [/<script defer src="assets\/js\/page-loader\.v1\.js\?v=3"><\/script>/, "progressive page loader"],
    [/<title>[^<]+<\/title>/i, "title"],
    [/<meta\s+name="description"\s+content="[^"]+"/i, "meta description"],
    [/<link\s+rel="canonical"\s+href="https:\/\/www\.whiteforesthomes\.com\/[^"]*"/i, "canonical URL"],
    [/<meta\s+property="og:title"/i, "Open Graph title"],
    [/<script\s+type="application\/ld\+json">/i, "JSON-LD"],
  ];

  for (const [pattern, label] of requiredPatterns) {
    if (!pattern.test(html)) failures.push(`${file}: missing ${label}`);
  }


  const stylesheetRefs = matches(
    html,
    /<link\s+rel="stylesheet"\s+href="([^"]+)"/gi,
  ).map((match) => match[1]).filter((ref) => !ref.includes("no-js.css"));

  if (stylesheetRefs.includes("assets/css/styles.v1.css")) {
    failures.push(`${file}: still references the old monolithic stylesheet`);
  }

  const styles = photoLedPages.has(file)
    ? [...expectedStylesheets, "assets/css/src/pages/photo-led.css?v=5"]
    : expectedStylesheets;
  if (showcasePages.has(file)) styles.push("assets/css/src/pages/showcase.css?v=4");
  if (JSON.stringify(stylesheetRefs) !== JSON.stringify(styles)) {
    failures.push(`${file}: modular stylesheet list is missing or out of order`);
  }

  if (/<figcaption\b/i.test(html)) failures.push(`${file}: visible photo caption`);
  const navigation = html.match(/<ul class="site-nav-list[^"]*">([\s\S]*?)<\/ul>/)?.[1] || "";
  const navTargets = matches(navigation, /href="([^"]+)"/g).map((match) => match[1]);
  if (navTargets.join(",") !== "index.html,projects.html,services.html,process.html,about.html,contact.html") {
    failures.push(`${file}: expected six direct primary navigation links`);
  }

  const h1Count = matches(html, /<h1\b/gi).length;
  if (h1Count !== 1) failures.push(`${file}: expected 1 H1, found ${h1Count}`);

  const title = html.match(/<title>([^<]+)<\/title>/i)?.[1] || "";
  if (titles.has(title)) failures.push(`${file}: duplicate title also used by ${titles.get(title)}`);
  titles.set(title, file);
  const canonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
  if (canonicalURLs.has(canonical)) failures.push(`${file}: duplicate canonical URL ${canonical}`);
  canonicalURLs.add(canonical);
  if (canonical && !canonical.endsWith(file === "index.html" ? "/" : `/${file}`)) failures.push(`${file}: canonical points at another page`);
  const ids = matches(html, /\bid="([^"]+)"/gi).map((match) => match[1]);
  if (new Set(ids).size !== ids.length) failures.push(`${file}: duplicate element IDs`);
  for (const match of matches(html, /\b(?:aria-labelledby|aria-describedby|aria-controls|for)="([^"]+)"/gi)) {
    for (const id of match[1].split(/\s+/)) if (!ids.includes(id)) failures.push(`${file}: missing accessibility target #${id}`);
  }
  if (title.length > 65) warnings.push(`${file}: title is ${title.length} characters`);

  const description = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1] || "";
  if (!/name="robots" content="noindex/.test(html) && (description.length < 120 || description.length > 165)) {
    warnings.push(`${file}: description is ${description.length} characters`);
  }

  for (const jsonMatch of matches(html, /<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) {
    try {
      JSON.parse(jsonMatch[1]);
    } catch (error) {
      failures.push(`${file}: invalid JSON-LD (${error.message})`);
    }
  }

  const refs = matches(markup, /\b(?:href|src)="([^"]+)"/gi).map((match) => match[1]);
  for (const ref of refs) {
    if (/^(?:https?:|mailto:|tel:|data:)/i.test(ref)) continue;
    if (/^javascript:/i.test(ref) || ref === "#") {
      failures.push(`${file}: placeholder or unsafe reference ${ref}`);
      continue;
    }
    if (ref.includes("#")) {
      const [destination, fragment] = ref.split("#");
      const fragmentFile = destination.split("?")[0] || file;
      const contents = documents.get(fragmentFile) || await readFile(join(root, fragmentFile), "utf8").catch(() => "");
      let id;
      try { id = decodeURIComponent(fragment); } catch { id = fragment; }
      if (!matches(contents, /\bid="([^"]+)"/gi).some((match) => match[1] === id)) failures.push(`${file}: missing anchor/symbol target ${ref}`);
    }
    const clean = ref.split("#")[0].split("?")[0];
    if (clean && documents.get(clean)?.includes('<meta name="redirect-target"')) {
      failures.push(`${file}: internal link points to legacy redirect ${ref}`);
    }
    if (!clean || clean === "/") continue;

    const target = clean.startsWith("/") ? join(root, clean.slice(1)) : join(root, clean);
    try {
      await access(target);
    } catch {
      failures.push(`${file}: missing internal reference ${ref}`);
    }
  }

  for (const match of matches(html, /\bsrcset="([^"]+)"/gi)) {
    for (const item of match[1].split(",")) {
      const ref = item.trim().split(/\s+/)[0];
      if (/^https?:/.test(ref)) continue;
      try { await access(join(root, ref)); } catch { failures.push(`${file}: missing responsive image ${ref}`); }
    }
  }

  for (const match of matches(html, /<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    if (!/\bhref="[^"]+"/.test(match[1])) failures.push(`${file}: anchor without a destination`);
    if (!/aria-label(?:ledby)?="[^"]+"/.test(match[1]) && !match[2].replace(/<[^>]*>/g, "").trim() && !/alt="[^"]+"/.test(match[2])) failures.push(`${file}: link without an accessible name`);
    if (/target="_blank"/.test(match[1]) && !/rel="[^"]*noopener/.test(match[1])) failures.push(`${file}: new-tab link missing noopener`);
  }

  if (/\sstyle=/.test(html)) failures.push(`${file}: inline style is blocked by the site's Content Security Policy`);

  for (const image of matches(html, /<img\b[^>]*>/gi).map((match) => match[0])) {
    if (!/\balt="[^"]*"/i.test(image)) failures.push(`${file}: image missing alt attribute`);
    if (!/\bwidth="\d+"/i.test(image) || !/\bheight="\d+"/i.test(image)) {
      failures.push(`${file}: image missing width/height`);
    }
  }
}

const manifest = JSON.parse(await readFile(join(root, "site.webmanifest"), "utf8"));
for (const reference of [manifest.start_url, manifest.scope, ...manifest.icons.map((icon) => icon.src)]) {
  if (reference.startsWith("/")) failures.push(`Manifest URL ${reference} escapes a GitHub Pages project subdirectory`);
}

const rootFiles = ["robots.txt", "sitemap.xml", "site.webmanifest", "llms.txt", "privacy.html", "TODO-PRODUCTION.md"];
for (const file of rootFiles) {
  try {
    await access(join(root, file));
  } catch {
    failures.push(`Missing required root file: ${file}`);
  }
}

// Preserve the existing gallery's project attribution after consolidating the pages.
const churchPhotoNames = ["dark-kitchen-detail", "dark-kitchen-island-angle", "dark-kitchen-island-front", "living-room-wide", "open-plan-living-dining", "open-plan-living-kitchen", "church-brick-and-stone-exterior", "church-arched-entry-detail", "church-entry-staircase", "church-bedroom"];
const renovationPhotoNames = ["renovation-kitchen-island", "renovation-kitchen-angle", "renovation-kitchen-range", "renovation-washroom-one", "renovation-washroom-two-bath", "renovation-washroom-two-shower"];
const secondCustomHomePhotos = ["painted-double-doors-shiplap", "shiplap-fireplace-surround", "vaulted-kitchen-navy-island", "blue-house-winter-exterior", "white-kitchen-pendant-lighting", "laundry-built-in-cabinetry"];
const archedClosetPhoto = "arched-double-doors-hallway";
const additionalPortfolioPhotos = new Map([
  ...secondCustomHomePhotos.map(photo => [photo, "custom-home-two"]),
  [archedClosetPhoto, "carpentry"],

  ["addition-windowed-exterior", "additions"],
  ["addition-window-installation", "additions"],
  ["addition-exterior-construction", "additions"],
  ["addition-progress-wide", "additions"],
  ["addition-progress-side", "additions"],
  ["carpentry-kitchen-cabinetry", "carpentry"],
  ["carpentry-built-in-shelves", "carpentry"],
  ["carpentry-wood-bench-detail", "carpentry"],
  ["carpentry-wood-bench-installation", "carpentry"],
]);
const showcase = documents.get("projects.html") || "";
const featured = showcase.match(/<div class="showcase-featured-grid">([\s\S]*?)<\/div>/)?.[1] || "";
const featuredLinks = matches(featured, /<a\b[^>]*href="([^"]+)"/g).map(match => match[1]);
if (featuredLinks.join(",") !== "church-kitchen.html,custom-home-case-study.html,full-house-renovation.html") {
  failures.push("Expected featured order: Church Renovation, The Custom Home, Full Home.");
}
if (matches(showcase, /<button\b[^>]*data-photo-expand\b/g).length !== 36) {
  failures.push("The showcase must contain 36 selected gallery photos.");
}
const galleryPhotos = new Set();
for (const [category, file] of projectPages) {
  const page = documents.get(file) || "";
  const listing = documents.get("projects.html") || "";
  if (!listing.includes(`href="${file}"`)) {
    failures.push(`Showcase is missing a direct link to ${file}`);
  }
  const gallery = page.match(/<div class="work-gallery">([\s\S]*?)<\/div>/)?.[1];
  if (!gallery) failures.push(`${file}: missing photo gallery`);
  if (!page.includes('href="projects.html">All projects')) failures.push(`${file}: missing return link`);
  for (const figure of (gallery || "").matchAll(/<figure\b[^>]*>[\s\S]*?<\/figure>/g)) {
    const photo = figure[0].match(/<img[^>]*src="assets\/images\/([^"/]+)\.webp"/)?.[1];
    if (!photo) continue;
    if (galleryPhotos.has(photo)) failures.push(`Photo appears in more than one gallery: ${photo}`);
    galleryPhotos.add(photo);
    if (!/data-photo-description="[^"]+"/.test(figure[0])) failures.push(`Missing viewer description: ${photo}`);
    const expected = additionalPortfolioPhotos.get(photo) ??
      (churchPhotoNames.includes(photo) ? "church" : renovationPhotoNames.includes(photo) ? "full-house" : "custom-home");
    if (category !== expected) failures.push(`Photo has the wrong project page: ${photo}`);
  }
}
const galleryOnly = new Map([
  ["custom-home-two", "custom-homes-gallery"],
  ["additions", "additions-gallery"],
  ["carpentry", "carpentry-gallery"],
]);
for (const [category, galleryId] of galleryOnly) {
  const gallery = showcase.match(new RegExp(`<section\\b[^>]*id="${galleryId}"[^>]*>([\\s\\S]*?)<\\/section>`))?.[1] || "";
  for (const [photo, assignedCategory] of additionalPortfolioPhotos) {
    if (assignedCategory === category && !gallery.includes(`src="assets/images/${photo}.webp"`)) {
      failures.push(`${galleryId} is missing ${photo}.`);
    }
  }
}
if (galleryPhotos.size !== 23) failures.push(`Expected 23 photos on the three featured project pages, found ${galleryPhotos.size}.`);
const sitemap = await readFile(join(root, "sitemap.xml"), "utf8");
for (const route of redirects) {
  if (sitemap.includes(`/${route}</loc>`)) failures.push(`Sitemap includes a legacy redirect: ${route}`);
}
console.log(`Validated ${htmlFiles.length - redirects.size} pages and ${redirects.size} legacy redirects.`);
if (warnings.length) {
  console.log("\nWarnings:");
  warnings.forEach((warning) => console.log(`- ${warning}`));
}
if (failures.length) {
  console.error("\nFailures:");
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log("No blocking validation failures.");
}
