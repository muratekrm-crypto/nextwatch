#!/usr/bin/env node
// Builds nextwatch/data-library.js from public dataset mirrors.
// Usage: node tools/build-library.mjs <sources-dir>
// Sources (see README): MovieTweetings, IMDb-5000, Netflix titles/credits,
// TidyTuesday IMDb TV ratings, ankoorb IMDb tv_shows scrape.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = process.argv[2];
if (!SRC) { console.error("usage: build-library.mjs <sources-dir>"); process.exit(1); }
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "data-library.js");

const GENRES = ["Action","Adventure","Animation","Biography","Comedy","Crime","Documentary",
  "Drama","Family","Fantasy","History","Horror","Music","Musical","Mystery","News","Reality",
  "Romance","Sci-Fi","Short","Sport","Thriller","War","Western","Teen","Game-Show","Talk-Show"];
const GIDX = new Map(GENRES.map((g, i) => [g.toLowerCase(), i]));
const GENRE_ALIASES = new Map(Object.entries({
  "sci-fi": "sci-fi", "scifi": "sci-fi", "science fiction": "sci-fi", "science-fiction": "sci-fi",
  "documentation": "documentary", "docuseries": "documentary", "film-noir": "crime",
  "musical": "musical", "music": "music", "reality-tv": "reality", "reality": "reality",
  "game-show": "game-show", "talk-show": "talk-show", "biography": "biography", "european": null,
}));

function genreBit(raw) {
  if (!raw) return null;
  let g = raw.trim().toLowerCase();
  if (GENRE_ALIASES.has(g)) g = GENRE_ALIASES.get(g);
  if (g === null || g === undefined) return null;
  const i = GIDX.get(g);
  return i === undefined ? null : i;
}
function genreMask(list) {
  let m = 0;
  for (const raw of list || []) { const i = genreBit(raw); if (i !== null) m |= (1 << i); }
  return m;
}

function decodeEntities(s) {
  return s.replace(/&x27;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}
// IMDb ids are 7+ digits; some sources over-pad them ("000000000106519").
function normId(raw) {
  const digits = String(raw || "").replace(/\D/g, "").replace(/^0+/, "");
  return digits ? digits.padStart(7, "0") : "";
}
function normTitle(s) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}
function trimDesc(s) {
  if (!s) return "";
  s = s.replace(/�/g, "").replace(/\s+/g, " ").trim();
  return s.length > 230 ? s.slice(0, 227).replace(/\s+\S*$/, "") + "…" : s;
}

// Robust CSV parser (quotes, embedded commas/newlines)
function parseCSV(text) {
  const rows = []; let row = [], field = "", inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}
function csvObjects(text) {
  const rows = parseCSV(text);
  const head = rows.shift().map(h => h.trim());
  return rows.map(r => { const o = {}; head.forEach((h, i) => o[h] = r[i] ?? ""); return o; });
}

// ---------- store ----------
// entry: {id (imdb digits, "" if unknown), type 0 movie/1 series, t, y, mask,
//         r (rating*10, 0 unknown), v votes, official (real imdb rating), d desc,
//         cast [names], dirs [names], pop (ranking votes)}
const byId = new Map();          // imdb id -> entry
const byTitle = new Map();       // `${type}|${normTitle}|${year}` -> entry (all entries)
let noIdEntries = [];

function titleKeys(e) {
  const keys = [];
  const nt = normTitle(e.t);
  for (const dy of [0, 1, -1]) keys.push(`${e.type}|${nt}|${e.y + dy}`);
  return keys;
}
function findByTitle(type, t, y) {
  const nt = normTitle(t);
  for (const dy of [0, 1, -1]) {
    const hit = byTitle.get(`${type}|${nt}|${(y || 0) + dy}`);
    if (hit) return hit;
  }
  return null;
}
function register(e) {
  e.trust = e.trust || 0;
  if (e.id) byId.set(e.id, e);
  else noIdEntries.push(e);
  for (const k of titleKeys(e)) if (!byTitle.has(k)) byTitle.set(k, e);
}
function mergeInto(t, s) { // target, source: fill blanks, prefer official ratings
  // Title language: sources flagged prefTitle carry international/English titles;
  // promote them to display and keep the previous (often original-language) title searchable.
  if (normTitle(s.t) !== normTitle(t.t)) {
    if (s.prefTitle) {
      if (!t.alt) t.alt = t.t;
      t.t = s.t;
      for (const k of titleKeys(t)) if (!byTitle.has(k)) byTitle.set(k, t);
    } else if (!t.alt) t.alt = s.t;
  }
  if (!t.mask && s.mask) t.mask = s.mask; else if (s.mask) t.mask |= s.mask;
  if (s.official && (!t.official || !t.r)) { t.r = s.r; t.official = true; }
  else if (!t.r && s.r) t.r = s.r;
  if (s.v > t.v && s.official) t.v = s.v;
  t.pop = Math.max(t.pop || 0, s.pop || 0, s.v || 0);
  if (!t.d && s.d) t.d = s.d;
  if ((!t.cast || !t.cast.length) && s.cast?.length) t.cast = s.cast;
  if ((!t.dirs || !t.dirs.length) && s.dirs?.length) t.dirs = s.dirs;
  if (!t.alt && s.alt) t.alt = s.alt;
  if (!t.id && s.id) { t.id = s.id; byId.set(t.id, t); noIdEntries = noIdEntries.filter(x => x !== t); }
}
// Id trust: 3 = taken from IMDb's own data, 2 = hand-curated, 1 = third-party catalog.
function addEntry(e) {
  e.t = decodeEntities(e.t);
  if (e.alt) e.alt = decodeEntities(e.alt);
  if (e.d) e.d = decodeEntities(e.d);
  let existing = e.id && byId.get(e.id);
  if (!existing) {
    const hit = findByTitle(e.type, e.t, e.y);
    if (hit && e.id && hit.id && e.id !== hit.id) {
      // two ids from IMDb's own data under one name are different works (remakes, namesakes)
      if ((e.trust || 0) >= 3 && (hit.trust || 0) >= 3) { register(e); return e; }
      if ((e.trust || 0) > (hit.trust || 0) && !byId.has(e.id)) {
        byId.delete(hit.id); hit.id = e.id; hit.trust = e.trust; byId.set(hit.id, hit);
      }
    }
    existing = hit;
  }
  if (existing) { mergeInto(existing, e); return existing; }
  register(e); return e;
}

// ---------- 1. MovieTweetings: movies base ----------
{
  const lines = readFileSync(join(SRC, "mt-movies.dat"), "utf8").split("\n");
  let n = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const [rawId, rawTitle, rawGenres] = line.split("::");
    if (!rawId || !rawTitle) continue;
    const id = normId(rawId);
    const m = rawTitle.match(/^(.*)\((\d{4})\)\s*$/);
    if (!m) continue;
    const t = decodeEntities(m[1].trim());
    const y = +m[2];
    if (!t || !y) continue;
    addEntry({ id, trust: 3, type: 0, t, y, mask: genreMask((rawGenres || "").trim().split("|")),
      r: 0, v: 0, official: false, d: "", cast: [], dirs: [], pop: 0 });
    n++;
  }
  console.log("MovieTweetings movies:", n);
}

// ---------- 2. MovieTweetings ratings → popularity + fan rating ----------
{
  const agg = new Map();
  const data = readFileSync(join(SRC, "mt-ratings.dat"), "utf8");
  let start = 0;
  while (start < data.length) {
    let end = data.indexOf("\n", start);
    if (end === -1) end = data.length;
    const line = data.slice(start, end); start = end + 1;
    const p1 = line.indexOf("::"); if (p1 === -1) continue;
    const p2 = line.indexOf("::", p1 + 2); if (p2 === -1) continue;
    const p3 = line.indexOf("::", p2 + 2);
    const mid = normId(line.slice(p1 + 2, p2));
    const r = +line.slice(p2 + 2, p3 === -1 ? line.length : p3);
    const a = agg.get(mid) || [0, 0];
    a[0]++; a[1] += r; agg.set(mid, a);
  }
  let used = 0;
  for (const [mid, [count, sum]] of agg) {
    const e = byId.get(mid);
    if (!e) continue;
    e.pop = Math.max(e.pop, count * 40);
    if (!e.r && count >= 5) e.r = Math.round((sum / count) * 10); // fan rating fallback
    used++;
  }
  console.log("MovieTweetings ratings applied to:", used);
}

// ---------- 3. IMDb-5000: cast/director/votes for top movies ----------
{
  const rows = csvObjects(readFileSync(join(SRC, "imdb5000.csv"), "utf8"));
  let n = 0;
  for (const r of rows) {
    const idm = (r.movie_imdb_link || "").match(/title\/tt(\d+)/);
    if (!idm) continue;
    const y = +r.title_year || 0;
    if (!y) continue; // few TV rows in this file lack years — skip
    const t = (r.movie_title || "").replace(/ /g, " ").trim();
    if (!t) continue;
    const cast = [r.actor_1_name, r.actor_2_name, r.actor_3_name].map(s => (s || "").trim()).filter(Boolean);
    const dirs = [(r.director_name || "").trim()].filter(Boolean);
    addEntry({ id: normId(idm[1]), trust: 3, type: 0, t, y,
      mask: genreMask((r.genres || "").split("|")),
      r: Math.round(parseFloat(r.imdb_score) * 10) || 0, v: +r.num_voted_users || 0,
      official: !!parseFloat(r.imdb_score), d: "", cast, dirs, pop: +r.num_voted_users || 0, prefTitle: true });
    n++;
  }
  console.log("IMDb-5000 rows:", n);
}

// ---------- 3b. IMDb extensive dataset: ALL movies with an audience (85k) ----------
// Every IMDb feature film with 100+ votes (snapshot Jan 2020): id, genres,
// director, cast, description, rating, votes. Descriptions kept only for
// well-known titles to protect the artifact/page size budget.
{
  const rows = csvObjects(readFileSync(join(SRC, "imdb-ext.csv"), "utf8"));
  let n = 0;
  for (const r of rows) {
    const idm = (r.imdb_title_id || "").match(/^tt(\d+)$/);
    if (!idm) continue;
    const ym = String(r.year || "").match(/(\d{4})/);
    if (!ym) continue;
    const t = (r.title || "").trim();
    if (!t) continue;
    const votes = +r.votes || 0;
    const cast = (r.actors || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 3);
    const dirs = (r.director || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 1);
    const alt = (r.original_title || "").trim();
    addEntry({ id: normId(idm[1]), trust: 3, type: 0, t, y: +ym[1],
      mask: genreMask((r.genre || "").split(",")),
      r: Math.round(parseFloat(r.avg_vote) * 10) || 0, v: votes,
      official: !!parseFloat(r.avg_vote),
      d: votes >= 20000 ? trimDesc(r.description) : "",
      cast, dirs, pop: votes,
      alt: alt && normTitle(alt) !== normTitle(t) ? alt : "" });
    n++;
  }
  console.log("IMDb extensive rows:", n);
}

// ---------- 4. Netflix catalog: titles + credits (movies AND series) ----------
{
  const rows = csvObjects(readFileSync(join(SRC, "nf-titles.csv"), "utf8"));
  const credits = csvObjects(readFileSync(join(SRC, "nf-credits.csv"), "utf8"));
  const credByJW = new Map();
  for (const c of credits) {
    const b = credByJW.get(c.id) || { cast: [], dirs: [] };
    if (c.role === "ACTOR" && b.cast.length < 4 && c.name) b.cast.push(c.name.trim());
    if (c.role === "DIRECTOR" && b.dirs.length < 2 && c.name) b.dirs.push(c.name.trim());
    credByJW.set(c.id, b);
  }
  let n = 0;
  for (const r of rows) {
    const t = (r.title || "").trim();
    const y = +r.release_year || 0;
    if (!t || !y) continue;
    const type = r.type === "SHOW" ? 1 : 0;
    const idm = (r.imdb_id || "").match(/^tt(\d+)$/);
    const genres = (r.genres || "").replace(/[\[\]']/g, "").split(",");
    const cred = credByJW.get(r.id) || { cast: [], dirs: [] };
    addEntry({ id: idm ? normId(idm[1]) : "", trust: 1, type, t, y,
      mask: genreMask(genres),
      r: Math.round(parseFloat(r.imdb_score) * 10) || 0, v: Math.round(+r.imdb_votes) || 0,
      official: !!parseFloat(r.imdb_score), d: trimDesc(r.description),
      cast: cred.cast, dirs: type === 0 ? cred.dirs : [], pop: Math.round(+r.imdb_votes) || 0, prefTitle: true });
    n++;
  }
  console.log("Netflix titles:", n);
}

// ---------- 5. TidyTuesday IMDb TV ratings: series with real ids ----------
{
  const rows = csvObjects(readFileSync(join(SRC, "tt-tv.csv"), "utf8"));
  const shows = new Map();
  for (const r of rows) {
    const idm = (r.titleId || "").match(/^tt(\d+)$/);
    if (!idm) continue;
    const s = shows.get(idm[1]) || { t: r.title, ys: [], rs: [], genres: r.genres };
    s.ys.push(+String(r.date).slice(0, 4)); s.rs.push(parseFloat(r.av_rating) || 0);
    shows.set(idm[1], s);
  }
  let n = 0;
  for (const [id, s] of shows) {
    const y = Math.min(...s.ys);
    const r = s.rs.reduce((a, b) => a + b, 0) / s.rs.length;
    addEntry({ id: normId(id), trust: 3, type: 1, t: s.t.trim(), y,
      mask: genreMask((s.genres || "").split(",")),
      r: Math.round(r * 10) || 0, v: 0, official: true, d: "", cast: [], dirs: [],
      pop: 30000 }); // seen on IMDb's popular-TV radar → decent rank floor
    n++;
  }
  console.log("TidyTuesday shows:", n);
}

// ---------- 6. ankoorb IMDb tv scrape: popular series (no ids) ----------
{
  const rows = csvObjects(readFileSync(join(SRC, "ankoorb-tv.csv"), "utf8"));
  let n = 0;
  for (const r of rows) {
    const t = (r.title || "").trim();
    const ym = (r.year || "").match(/(\d{4})/);
    if (!t || !ym) continue;
    const y = +ym[1];
    const votes = +((r.votes || "").replace(/[^0-9]/g, "")) || 0;
    const genres = (r.genre || "").replace(/\[|\]|u'|'/g, "").split(",");
    addEntry({ id: "", type: 1, t, y, mask: genreMask(genres),
      r: Math.round(parseFloat(r.rating) * 10) || 0, v: votes, official: !!parseFloat(r.rating),
      d: trimDesc(r.text), cast: [], dirs: [], pop: votes });
    n++;
  }
  console.log("ankoorb shows:", n);
}

// ---------- 7. Curated overlay: ensure presence + top ranking ----------
{
  const dir = join(dirname(fileURLToPath(import.meta.url)), "..");
  const load = (f, name) => {
    const src = readFileSync(join(dir, f), "utf8").replace("const " + name, "var " + name);
    return (0, eval)(src + ";" + name);
  };
  const cur = [...load("data-movies.js", "MOVIES").map(m => ({ ...m, type: 0 })),
               ...load("data-series.js", "SERIES").map(s => ({ ...s, type: 1 }))];
  for (const c of cur) {
    const idm = (c.imdb || "").match(/^tt(\d+)$/);
    addEntry({ id: idm ? normId(idm[1]) : "", trust: 2, type: c.type, t: c.t, y: c.y,
      mask: genreMask(c.g), r: Math.round(c.r * 10), v: 0, official: true,
      d: c.d, cast: c.cast.filter(x => !/various/i.test(x)), dirs: [],
      pop: 500000, prefTitle: true }); // hand-picked classics deserve top-of-list search rank
  }
  console.log("curated overlaid:", cur.length);
}

// ---------- dedupe id-less vs id'd (same type+title, any listed year key) ----------
noIdEntries = noIdEntries.filter(e => {
  const hit = findByTitle(e.type, e.t, e.y);
  return !(hit && hit !== e && hit.id);
});

// ---------- emit ----------
const entries = [...byId.values(), ...noIdEntries];
// names table
const nameIdx = new Map();
const names = [];
const nid = (nm) => {
  if (!nameIdx.has(nm)) { nameIdx.set(nm, names.length); names.push(nm); }
  return nameIdx.get(nm);
};
entries.sort((a, b) => (b.pop || 0) - (a.pop || 0));
const rows = entries.map(e => [
  e.id || 0, e.type, e.t, e.y, e.mask,
  e.r || 0, e.official ? 1 : 0, Math.round(e.pop || 0),
  e.d || 0,
  (e.cast || []).map(nid), (e.dirs || []).map(nid),
  e.alt && e.alt.toLowerCase() !== e.t.toLowerCase() ? e.alt : 0,
]);
const stats = {
  total: rows.length,
  movies: rows.filter(r => r[1] === 0).length,
  series: rows.filter(r => r[1] === 1).length,
  withImdbId: rows.filter(r => r[0] !== 0).length,
  withCast: rows.filter(r => r[9].length).length,
  withDesc: rows.filter(r => r[8] !== 0).length,
};
console.log(stats);
const out = "// NextWatch library — generated by tools/build-library.mjs. Do not edit by hand.\n" +
  "// Sources: MovieTweetings, IMDb-5000, Netflix/JustWatch catalog, TidyTuesday IMDb TV, IMDb TV scrape.\n" +
  "// Row: [imdbId|0, type(0=movie,1=series), title, year, genreMask, rating*10, officialRating, popularity, desc|0, castIds, directorIds, altTitle|0]\n" +
  "var LIB_GENRES=" + JSON.stringify(GENRES) + ";\n" +
  "var LIB_NAMES=" + JSON.stringify(names) + ";\n" +
  "var LIB_ROWS=" + JSON.stringify(rows) + ";\n";
writeFileSync(OUT, out);
console.log("wrote", OUT, (out.length / 1048576).toFixed(2) + "MB");
