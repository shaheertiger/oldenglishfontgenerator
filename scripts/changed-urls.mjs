#!/usr/bin/env node
// Page URLs whose content changed between two git refs, for IndexNow after a
// deploy (growth plan step 5: only the changed URLs).
//   node scripts/changed-urls.mjs <fromRef> [toRef=HEAD] > /tmp/changed.txt
//   npm run indexnow -- --file /tmp/changed.txt
// Maps content source files to their URLs; shared code (components, CSS) is
// not mapped on purpose: a layout change is not a content change.
// Also lists URLs REMOVED between the refs (Bing Webmaster, Dec 3 2026: "Notify
// IndexNow of dead links"): new 301 sources and 410s in lib/redirects.mjs and
// deleted content files. They are not in the sitemap, so nothing else tells
// Bing to recrawl them.
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [from, to = "HEAD"] = process.argv.slice(2);
if (!from) { console.error("usage: node scripts/changed-urls.mjs <fromRef> [toRef]"); process.exit(1); }
const files = execFileSync("git", ["diff", "--name-only", `${from}..${to}`], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
const urls = new Set();
const CHARS = "abcdefghijklmnopqrstuvwxyz0123456789".split("");
const show = (ref, f) => { try { return execFileSync("git", ["show", `${ref}:${f}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { return null; } };
for (const f of files) {
  if (f.startsWith("content/pages/") && !f.endsWith("index.ts") && !f.endsWith("types.ts")) {
    // A deleted page file is a removed URL: read its slug from the old version.
    const src = existsSync(f) ? readFileSync(f, "utf8") : show(from, f);
    if (!src) continue;
    if (src.includes("@retired")) continue;
    const m = src.match(/slug:\s*"([^"]*)"/);
    if (m) urls.add(m[1] ? `/${m[1]}` : "/");
  } else if (f.startsWith("content/fonts/")) {
    urls.add(`/fonts/${f.split("/").pop().replace(/\.ts$/, "")}`);
  } else if (f.startsWith("content/apps/")) {
    urls.add(`/fonts/old-english/${f.split("/").pop().replace(/\.ts$/, "")}`);
  } else if (f.startsWith("content/blog/")) {
    urls.add(`/blog/${f.split("/").pop().replace(/\.ts$/, "")}`);
  } else if (["lib/different-fonts.ts", "lib/letters.ts", "lib/char-history.ts"].includes(f)) {
    urls.add("/different-fonts");
    CHARS.forEach((c) => urls.add(`/different-fonts/${c}`));
  } else if (f === "lib/owners.ts") {
    // Definitions live here: every owner page changed.
    for (const m of readFileSync(f, "utf8").matchAll(/path:\s*"([^"]+)"/g)) urls.add(m[1]);
  } else if (f.startsWith("app/") && f.endsWith("page.tsx") && !f.includes("[")) {
    urls.add("/" + f.replace(/^app\//, "").replace(/\/?page\.tsx$/, ""));
  }
}

// URLs that became 301/410 between the refs (redirect sources and GONE entries
// added to lib/redirects.mjs). Both versions are imported from temp copies.
const deadAt = async (ref) => {
  const src = show(ref, "lib/redirects.mjs");
  if (!src) return new Set();
  const file = join(mkdtempSync(join(tmpdir(), "redirects-")), "redirects.mjs");
  writeFileSync(file, src);
  const m = await import(file);
  return new Set([...(m.REDIRECTS ?? []).map((r) => r.source), ...(m.GONE ?? [])]);
};
if (files.includes("lib/redirects.mjs")) {
  const before = await deadAt(from);
  for (const p of await deadAt(to)) if (!before.has(p)) urls.add(p);
}
console.log([...urls].sort().join("\n"));
