import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
const source = await readFile(new URL("../assets/js/script.v2.js", import.meta.url), "utf8");
const html = await readFile(new URL("../contact.html", import.meta.url), "utf8");
const segment = source.slice(source.indexOf("const inquiryForm ="), source.indexOf("// Contact clicks"));
function harness(fetch) {
  const button = { disabled: false, textContent: "Submit project inquiry" };
  const status = { hidden: true };
  const attrs = new Map([["action", "/thank-you.html"]]);
  const storage = new Map();
  let callback, navigation;
  const entries = [["form-name", "project-inquiry"], ["bot-field", ""], ["email", "test@example.invalid"], ["first-name", "Test"], ["privacy-consent", "agreed"]];
  const form = {
    querySelector: sel => sel.includes("submit") ? button : sel.includes("data-inquiry-status") ? status : null,
    addEventListener: (name, cb) => { if (name === "submit") callback = cb; },
    setAttribute: (k,v) => attrs.set(k,v), getAttribute: k => attrs.get(k), removeAttribute: k => attrs.delete(k),
  };
  const doc = { querySelector: sel => sel.startsWith("form") ? form : null };
  const loc = { protocol: "https:", hostname: "www.whiteforesthomes.com", search: "", assign: url => { navigation = url; } };
  const session = { setItem: (k,v) => storage.set(k,v), removeItem: k => storage.delete(k) };
  new Function("document", "location", "sessionStorage", "FormData", "fetch", segment)(doc, loc, session, class { constructor() { return entries; } }, fetch);
  return { button, status, attrs, storage, entries, get navigation() { return navigation; }, submit: () => callback({ preventDefault() {} }) };
}
test("static form keeps Netlify name, honeypot, native fallback and email", () => {
  assert.match(html, /name="project-inquiry" method="POST" action="\/thank-you\.html" data-netlify="true" netlify-honeypot="bot-field"/);
  assert.match(html, /name="form-name" value="project-inquiry"/);
  assert.match(html, /<input name="bot-field" \/>/);
  assert.match(html, /name="email" type="email" autocomplete="email"/);
  assert.doesNotMatch(html, /company-website/);
});
test("successful request uses URL encoding and only then navigates", async () => {
  const h = harness(async (url, opts) => {
    assert.equal(url, "/"); assert.equal(opts.method, "POST");
    assert.equal(opts.headers["Content-Type"], "application/x-www-form-urlencoded");
    const fields = new URLSearchParams(opts.body);
    assert.equal(fields.get("form-name"), "project-inquiry");
    assert.equal(fields.get("bot-field"), "");
    assert.equal(fields.get("email"), "test@example.invalid");
    assert.equal(h.storage.size, 0);
    return { ok: true, status: 200 };
  });
  await h.submit();
  assert.equal(h.navigation, "/thank-you.html");
  assert(h.storage.has("wfh_inquiry_accepted_v2"));
});
for (const [name, response] of [["HTTP failure", async () => ({ ok: false, status: 500 })], ["network failure", async () => { throw Error("offline"); }]]) {
  test(name + " preserves data, permits retry and avoids false conversion", async () => {
    const h = harness(response); await h.submit();
    assert.equal(h.navigation, undefined); assert.equal(h.storage.size, 0);
    assert.equal(h.button.disabled, false); assert.equal(h.status.hidden, false);
    assert.equal(h.entries.find(x => x[0] === "email")[1], "test@example.invalid");
  });
}
test("double-click sends one request and does not clear honeypot", async () => {
  let resolve, requests=0;
  const h = harness((url,opts) => { requests++; assert.equal(new URLSearchParams(opts.body).get("bot-field"), "filled"); return new Promise(r => resolve=r); });
  h.entries[1][1]="filled";
  const first=h.submit(); await h.submit(); assert.equal(requests,1);
  resolve({ok:true,status:200}); await first;
});
