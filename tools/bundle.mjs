#!/usr/bin/env node
// Bundles index.html + styles.css + all scripts into the single-file NextWatch.html.
// Usage: node tools/bundle.mjs            (write NextWatch.html)
//        node tools/bundle.mjs --check    (exit 1 if NextWatch.html is out of date)
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(DIR, f), "utf8");
// Inline JS must not close its own <script> element early.
const safeJs = (s) => s.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");

let html = read("index.html");
const CSS_TAG = '<link rel="stylesheet" href="styles.css" />';
if (!html.includes(CSS_TAG)) throw new Error("stylesheet link not found in index.html");
// Function replacers: a string replacement would treat "$$" / "$&" in the data as patterns.
html = html.replace(CSS_TAG, () => "<style>\n" + read("styles.css") + "\n  </style>");

const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)];
if (!scripts.length) throw new Error("no <script src> tags found in index.html");
const js = scripts.map((m) => safeJs(read(m[1]))).join("\n");
html = html.replace(scripts[0][0], () => "<script>\n" + js + "\n  </script>");
for (const m of scripts.slice(1)) html = html.replace(m[0], () => "");
html = html.replace(/\n\s*\n(\s*<\/body>)/, "\n$1");

const OUT = join(DIR, "NextWatch.html");
if (process.argv.includes("--check")) {
  let current = "";
  try { current = readFileSync(OUT, "utf8"); } catch {}
  if (current !== html) { console.error("NextWatch.html is out of date — run: node tools/bundle.mjs"); process.exit(1); }
  console.log("NextWatch.html is up to date");
} else {
  writeFileSync(OUT, html);
  console.log("wrote NextWatch.html", (html.length / 1048576).toFixed(2) + "MB");
}
