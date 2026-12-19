// NextWatch — find your next favorite movie or series
// Library: ~100k titles built from public datasets (see tools/build-library.mjs).
// Live layer: IMDb suggestion + Cinemeta lookups in the browser cover the rest of IMDb.
(function () {
  "use strict";

  // ---------- helpers ----------
  function norm(s) {
    return s.toLowerCase()
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9 ]/g, " ")
      .replace(/\s+/g, " ").trim();
  }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  var FEEL = { "Action": "Action-packed", "Adventure": "Adventurous", "Animation": "Playful",
    "Biography": "True story", "Comedy": "Funny", "Crime": "Gritty", "Documentary": "Real life",
    "Drama": "Emotional", "Family": "Feel-good", "Fantasy": "Magical", "History": "Epic",
    "Horror": "Scary", "Music": "Full of music", "Musical": "Full of music", "Mystery": "Puzzling",
    "Romance": "Romantic", "Sci-Fi": "Mind-bending", "Sport": "Underdog spirit", "Thriller": "Tense",
    "War": "Intense", "Western": "Rugged", "Teen": "Young at heart", "Reality": "Unscripted" };

  // ---------- load library ----------
  var ITEMS = [];           // {id,type,t,y,mask,r,off,pop,d,cast[],dirs[],cur,alt}
  var SEARCH_KEYS = [];     // normalized titles, same order as ITEMS
  var ALT_KEYS = [];        // normalized original/alternate titles
  var ALT_ITEMS = [];       // item for each ALT_KEYS entry
  var NAME_TO_IDX = null;   // lazy: lowercased person name -> LIB_NAMES index

  (function buildItems() {
    var curatedById = {};
    var curated = MOVIES.map(function (m) { m.type = 0; return m; })
      .concat(SERIES.map(function (s) { s.type = 1; return s; }));
    var curatedByTitle = {};
    var titleKey = function (type, t, y) { return type + "|" + norm(t) + "|" + y; };
    curated.forEach(function (c) {
      var m = (c.imdb || "").match(/^tt(\d+)$/);
      if (m) curatedById[m[1].replace(/^0+/, "")] = c;
      curatedByTitle[titleKey(c.type, c.t, c.y)] = c;
    });
    for (var i = 0; i < LIB_ROWS.length; i++) {
      var r = LIB_ROWS[i];
      var id = r[0] === 0 ? "" : String(r[0]);
      var cur = (id && curatedById[id.replace(/^0+/, "")]) || curatedByTitle[titleKey(r[1], r[2], r[3])] || null;
      var item = { id: id, type: r[1], t: r[2], y: r[3], mask: r[4],
        r: r[5] / 10, off: !!r[6], pop: r[7], d: r[8] === 0 ? "" : r[8],
        cast: r[9], dirs: r[10], alt: r[11] ? r[11] : "", cur: cur };
      if (cur) delete curatedByTitle[titleKey(cur.type, cur.t, cur.y)];
      if (item.cur && !item.d) item.d = item.cur.d;
      ITEMS.push(item);
      SEARCH_KEYS.push(norm(r[2]));
      if (item.alt) { ALT_KEYS.push(norm(item.alt)); ALT_ITEMS.push(item); }
    }
  })();

  function genresOf(item) {
    var g = [];
    for (var i = 0; i < LIB_GENRES.length; i++) if (item.mask & (1 << i)) g.push(LIB_GENRES[i]);
    return g;
  }
  function feelsOf(item) {
    if (item.cur) return item.cur.tone;
    var f = [], seen = {};
    genresOf(item).forEach(function (g) {
      var w = FEEL[g];
      if (w && !seen[w]) { seen[w] = 1; f.push(w); }
    });
    return f.slice(0, 3);
  }
  function castNames(item) { return (item.cast || []).map(function (i) { return LIB_NAMES[i]; }); }
  function dirNames(item) { return (item.dirs || []).map(function (i) { return LIB_NAMES[i]; }); }
  function imdbUrl(item) {
    if (item.id) return "https://www.imdb.com/title/tt" + item.id + "/";
    return "https://www.imdb.com/find/?q=" + encodeURIComponent(item.t + " " + (item.y || ""));
  }
  function descOf(item) {
    if (item.d) return item.d;
    var g = genresOf(item);
    var kind = item.type === 0 ? "movie" : "series";
    if (!g.length) return "A " + item.y + " " + kind + ".";
    return "A " + g.slice(0, 2).join(" and ").toLowerCase() + " " + kind + " from " + item.y + ".";
  }

  function nameLookup() {
    if (!NAME_TO_IDX) {
      NAME_TO_IDX = {};
      for (var i = 0; i < LIB_NAMES.length; i++) NAME_TO_IDX[LIB_NAMES[i].toLowerCase()] = i;
    }
    return NAME_TO_IDX;
  }

  // ---------- search ----------
  function findMatches(query, max) {
    max = max || 8;
    var q = norm(query);
    if (!q) return [];
    var exact = [], prefix = [], within = [];
    var seen = new Set();
    var place = function (k, item) {
      if (k === q) exact.push(item);
      else if (k.lastIndexOf(q, 0) === 0) prefix.push(item);
      else if (q.length >= 3 && k.indexOf(q) !== -1) within.push(item);
      else return;
      seen.add(item);
    };
    for (var i = 0; i < SEARCH_KEYS.length; i++) place(SEARCH_KEYS[i], ITEMS[i]);
    for (var j = 0; j < ALT_KEYS.length; j++) {
      if (!seen.has(ALT_ITEMS[j])) place(ALT_KEYS[j], ALT_ITEMS[j]);
    }
    var byPop = function (a, b) { return b.pop - a.pop; };
    exact.sort(byPop); prefix.sort(byPop); within.sort(byPop);
    var out = [], used = new Set();
    exact.concat(prefix, within).forEach(function (it) {
      if (!used.has(it)) { used.add(it); out.push(it); }
    });
    return out.slice(0, max);
  }
  function exactMatch(query) {
    var m = findMatches(query, 1);
    if (!m.length) return null;
    var q = norm(query);
    return (norm(m[0].t) === q || (m[0].alt && norm(m[0].alt) === q)) ? m[0] : null;
  }

  // ---------- live IMDb layer (runs in the visitor's browser) ----------
  var live = { supported: true };

  function liveSuggest(query) {
    var q = norm(query).replace(/ /g, "_");
    if (!q) return Promise.resolve([]);
    var url = "https://v3.sg.media-imdb.com/suggestion/titles/" + q[0] + "/" + encodeURIComponent(q) + ".json";
    return fetch(url).then(function (res) { return res.json(); }).then(function (data) {
      return (data.d || []).map(function (d) {
        var qq = (d.q || "").toLowerCase();
        var type = /series/.test(qq) ? 1 : (/feature|movie|video/.test(qq) ? 0 : -1);
        if (type === -1 || !/^tt/.test(d.id || "")) return null;
        return { id: d.id.slice(2), type: type, t: d.l, y: d.y || 0, live: true, actors: d.s || "" };
      }).filter(Boolean).slice(0, 5);
    });
  }
  function cinemetaSearch(query) {
    var enc = encodeURIComponent(query.trim());
    var one = function (kind, type) {
      return fetch("https://v3-cinemeta.strem.io/catalog/" + kind + "/top/search=" + enc + ".json")
        .then(function (r) { return r.json(); })
        .then(function (d) {
          return (d.metas || []).map(function (m) {
            if (!/^tt/.test(m.id || "")) return null;
            return { id: m.id.slice(2), type: type, t: m.name,
              y: parseInt(m.releaseInfo, 10) || 0, live: true, actors: "" };
          }).filter(Boolean);
        }).catch(function () { return []; });
    };
    return Promise.all([one("movie", 0), one("series", 1)]).then(function (r) {
      return r[0].concat(r[1]).slice(0, 6);
    });
  }
  function liveSearch(query) {
    if (!live.supported) return Promise.resolve([]);
    return liveSuggest(query).catch(function () { return cinemetaSearch(query); })
      .then(function (results) {
        var have = {};
        return results.filter(function (r) {
          if (r.id && libById(r.id)) return false; // already local
          var k = r.type + "|" + norm(r.t) + "|" + r.y;
          if (have[k]) return false;
          have[k] = 1;
          return true;
        });
      })
      .catch(function () { live.supported = false; return []; });
  }
  var idIndex = null;
  function libById(id) {
    if (!idIndex) {
      idIndex = {};
      ITEMS.forEach(function (it) { if (it.id) idIndex[it.id.replace(/^0+/, "")] = it; });
    }
    return idIndex[String(id).replace(/^0+/, "")] || null;
  }
  function liveMeta(entry) {
    var kind = entry.type === 0 ? "movie" : "series";
    return fetch("https://v3-cinemeta.strem.io/meta/" + kind + "/tt" + entry.id + ".json")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var m = d.meta || {};
        var lk = nameLookup();
        var toIdx = function (arr) {
          return (arr || []).map(function (n) { return lk[String(n).toLowerCase()]; })
            .filter(function (x) { return x !== undefined; });
        };
        var mask = 0;
        (m.genres || []).forEach(function (g) {
          var i = LIB_GENRES.indexOf(g === "Science Fiction" ? "Sci-Fi" : g);
          if (i !== -1) mask |= (1 << i);
        });
        return { id: entry.id, type: entry.type, t: m.name || entry.t,
          y: parseInt(m.year || m.releaseInfo, 10) || entry.y, mask: mask,
          r: parseFloat(m.imdbRating) || 0, off: !!m.imdbRating, pop: 0,
          d: m.description || "", cast: toIdx(m.cast), dirs: toIdx(m.director),
          castRaw: m.cast || [], dirRaw: m.director || [], cur: null, live: true };
      });
  }
  function entryFromSuggestion(entry) {
    // Build a minimal record from suggestion data only (actors string), no genres.
    var lk = nameLookup();
    var cast = entry.actors ? entry.actors.split(",").map(function (s) { return s.trim(); }) : [];
    var idxs = cast.map(function (n) { return lk[n.toLowerCase()]; })
      .filter(function (x) { return x !== undefined; });
    return { id: entry.id, type: entry.type, t: entry.t, y: entry.y, mask: 0, r: 0, off: false,
      pop: 0, d: "", cast: idxs, dirs: [], castRaw: cast, dirRaw: [], cur: null, live: true };
  }

  // ---------- recommendation engine ----------
  function bitCount(x) { var c = 0; while (x) { x &= x - 1; c++; } return c; }

  function overlapChips(a, b) {
    if (!a || !b) return [];
    var bn = b.map(norm);
    return a.filter(function (x) { return bn.indexOf(norm(x)) !== -1; });
  }

  function similarity(base, other) {
    var reasons = [];
    var score = 0;

    var shared = base.mask & other.mask;
    var g = bitCount(shared);
    if (g) {
      score += Math.min(g, 3) * 2.2;
      var gl = [];
      for (var i = 0; i < LIB_GENRES.length && gl.length < 2; i++)
        if (shared & (1 << i)) gl.push(LIB_GENRES[i]);
      reasons.push({ w: 1.5, txt: "Same style: " + gl.join(", ") });
    }

    if (base.cur && other.cur) {
      var tone = overlapChips(base.cur.tone, other.cur.tone);
      score += tone.length * 2;
      if (tone.length) reasons.push({ w: 2, txt: "Same feeling: " + tone.slice(0, 2).join(", ").toLowerCase() });
      var topic = overlapChips(base.cur.topic, other.cur.topic);
      score += topic.length * 2.5;
      if (topic.length) reasons.push({ w: 2.5, txt: "Also about " + topic.slice(0, 2).join(" and ").toLowerCase() });
    }

    var dShared = [];
    (base.dirs || []).forEach(function (d) {
      if ((other.dirs || []).indexOf(d) !== -1) dShared.push(LIB_NAMES[d]);
    });
    if (!dShared.length && base.cur && other.cur && base.cur.dir && other.cur.dir &&
        norm(base.cur.dir) === norm(other.cur.dir)) dShared.push(other.cur.dir);
    if (dShared.length) {
      score += 4;
      reasons.push({ w: 4, txt: (base.type === 0 ? "Same director: " : "Same creator: ") + dShared[0] });
    }

    var cShared = [];
    (base.cast || []).forEach(function (c) {
      if ((other.cast || []).indexOf(c) !== -1) cShared.push(LIB_NAMES[c]);
    });
    if (cShared.length) {
      score += Math.min(cShared.length, 2) * 3;
      reasons.push({ w: 3, txt: "You'll see " + cShared.slice(0, 2).join(" and ") + " again" });
    }

    if (other.off && other.r >= 6.5) score += (other.r - 6.5) * 0.9;
    score += Math.log(other.pop + 10) * 0.17;

    var dy = Math.abs((base.y || 0) - (other.y || 0));
    if (dy <= 8) score += 0.7; else if (dy <= 18) score += 0.3;

    if (other.off && other.r >= 8.4) reasons.push({ w: 1, txt: "Viewers love it: rated " + other.r.toFixed(1) });
    else if (dy <= 8 && reasons.length < 3) reasons.push({ w: 0.5, txt: "From the same era" });

    var hasPerson = dShared.length || cShared.length;
    if (!g && !hasPerson) return null;

    reasons.sort(function (a, b) { return b.w - a.w; });
    return { score: score, reasons: reasons.slice(0, 3).map(function (r) { return r.txt; }) };
  }

  function recommend(base) {
    var scored = [];
    for (var i = 0; i < ITEMS.length; i++) {
      var o = ITEMS[i];
      if (o.type !== base.type) continue;
      if (o === base || (base.id && o.id === base.id)) continue;
      if (o.pop < 800 && !o.cur) continue; // keep junk out of the pool
      var sim = similarity(base, o);
      if (!sim || sim.score <= 4) continue;
      scored.push({ item: o, score: sim.score, reasons: sim.reasons });
    }
    scored.sort(function (a, b) { return b.score - a.score; });
    var top = scored.slice(0, 6);
    if (top.length) {
      var max = top[0].score;
      top.forEach(function (r) {
        r.match = Math.round(Math.min(98, Math.max(60, (r.score / max) * 98)));
      });
    }
    return top;
  }

  // ---------- rendering ----------
  var $ = function (id) { return document.getElementById(id); };
  var input = $("search-input");
  var dropdown = $("autocomplete");
  var results = $("results");
  var hero = $("hero");

  function chips(list, cls) {
    return list.map(function (x) { return '<span class="chip ' + cls + '">' + esc(x) + "</span>"; }).join("");
  }
  function typeBadge(item) {
    return '<span class="badge ' + (item.type === 0 ? "badge-movie" : "badge-series") + '">' +
      (item.type === 0 ? "Movie" : "Series") + "</span>";
  }
  function ratingHtml(item) {
    if (!item.r) return "";
    return '<div class="rating">★ ' + item.r.toFixed(1) +
      (item.off ? ' <span class="rating-site">on IMDb</span>' : ' <span class="rating-site">fan rating</span>') + "</div>";
  }

  function renderAnalysis(base) {
    var style = genresOf(base);
    var feels = feelsOf(base);
    var dirs = dirNames(base);
    if (!dirs.length && base.dirRaw) dirs = base.dirRaw;
    if (!dirs.length && base.cur && base.cur.dir) dirs = [base.cur.dir];
    var cast = castNames(base);
    if (!cast.length && base.castRaw) cast = base.castRaw;
    if (!cast.length && base.cur) cast = base.cur.cast;
    var people = dirs.slice(0, 2).concat(cast.slice(0, 3));
    var blocks = "";
    if (style.length) blocks += '<div class="analysis-block"><h4>Style</h4><div>' + chips(style, "chip-style") + "</div></div>";
    if (feels.length) blocks += '<div class="analysis-block"><h4>Feels like</h4><div>' + chips(feels, "chip-tone") + "</div></div>";
    if (base.cur) blocks += '<div class="analysis-block"><h4>About</h4><div>' + chips(base.cur.topic, "chip-topic") + "</div></div>";
    if (people.length) blocks += '<div class="analysis-block"><h4>' + (base.type === 0 ? "Director &amp; stars" : "The people in it") + '</h4><div>' + chips(people.slice(0, 4), "chip-people") + "</div></div>";
    return (
      '<section class="analysis reveal">' +
        '<p class="analysis-kicker">Because you like</p>' +
        '<div class="analysis-head">' +
          '<h2>' + esc(base.t) + (base.y ? ' <span class="year">(' + base.y + ")</span>" : "") + "</h2>" +
          typeBadge(base) + ratingHtml(base) +
        "</div>" +
        '<p class="analysis-desc">' + esc(descOf(base)) + "</p>" +
        (blocks ? '<div class="analysis-grid">' + blocks + "</div>" : "") +
        '<a class="analysis-imdb" href="' + imdbUrl(base) + '" target="_blank" rel="noopener">Open on IMDb &#8599;</a>' +
      "</section>"
    );
  }

  function renderCard(rec, i) {
    var it = rec.item;
    var initials = it.t.split(" ").slice(0, 2).map(function (w) { return (w[0] || "").toUpperCase(); }).join("");
    return (
      '<article class="card reveal" style="animation-delay:' + (i * 70) + 'ms">' +
        '<div class="card-top">' +
          '<div class="poster">' + esc(initials) + "</div>" +
          '<div class="card-title-wrap">' +
            '<div class="card-badges">' + typeBadge(it) +
              '<span class="match">' + rec.match + "% match</span></div>" +
            '<h3>' + esc(it.t) + (it.y ? ' <span class="year">(' + it.y + ")</span>" : "") + "</h3>" +
            ratingHtml(it) +
          "</div>" +
        "</div>" +
        '<p class="card-desc">' + esc(descOf(it)) + "</p>" +
        (rec.reasons.length
          ? '<div class="why"><h5>Why we picked it</h5><ul>' +
            rec.reasons.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") +
            "</ul></div>"
          : "") +
        '<a class="imdb-btn" href="' + imdbUrl(it) + '" target="_blank" rel="noopener">View on IMDb &#8599;</a>' +
      "</article>"
    );
  }

  function renderResults(base) {
    var recs = recommend(base);
    var label = base.type === 0 ? "movies" : "series";
    results.innerHTML =
      renderAnalysis(base) +
      '<h2 class="results-title reveal">' +
        (recs.length ? "Your next " + label : "We know this one, but need more clues to match it") +
      "</h2>" +
      '<div class="grid">' + recs.map(renderCard).join("") + "</div>";
    hero.classList.add("compact");
    results.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderLoading(title) {
    results.innerHTML = '<section class="notfound reveal"><h2>Looking up "' + esc(title) + '"…</h2>' +
      '<p>Fetching its details from IMDb.</p></section>';
    hero.classList.add("compact");
  }

  function renderNotFound(query) {
    var popular = ["Inception", "Breaking Bad", "Interstellar", "Stranger Things", "Parasite", "Friends"];
    results.innerHTML =
      '<section class="notfound reveal">' +
        "<h2>We couldn't find \"" + esc(query) + '"</h2>' +
        "<p>Check the spelling — or try one of these:</p>" +
        '<div class="suggest-chips">' +
        popular.map(function (t) {
          return '<button class="chip chip-suggest" data-title="' + esc(t) + '">' + esc(t) + "</button>";
        }).join("") +
        "</div>" +
      "</section>";
    hero.classList.add("compact");
  }

  // ---------- autocomplete ----------
  var activeIndex = -1;
  var acEntries = [];      // mixed local items and live entries
  var liveTimer = null;
  var liveSeq = 0;

  function acRow(m, i, isLive) {
    return (
      '<button class="ac-item' + (isLive ? " ac-live" : "") + '" data-i="' + i + '">' +
        '<span class="ac-title">' + esc(m.t) + (m.y ? ' <span class="year">(' + m.y + ")</span>" : "") + "</span>" +
        typeBadge(m) +
      "</button>"
    );
  }
  function paintDropdown(local, liveResults, pending) {
    acEntries = local.concat(liveResults);
    if (!acEntries.length && !pending) { hideDropdown(); return; }
    activeIndex = -1;
    var html = local.map(function (m, i) { return acRow(m, i, false); }).join("");
    if (liveResults.length || pending) {
      html += '<div class="ac-label">From IMDb — live search</div>';
      html += liveResults.map(function (m, i) { return acRow(m, local.length + i, true); }).join("");
      if (pending) html += '<div class="ac-pending">Searching IMDb…</div>';
    }
    dropdown.innerHTML = html;
    dropdown.classList.add("open");
  }
  function hideDropdown() {
    dropdown.classList.remove("open");
    dropdown.innerHTML = "";
    acEntries = [];
    activeIndex = -1;
  }

  function onType() {
    var v = input.value;
    var local = findMatches(v);
    var needLive = live.supported && norm(v).length >= 3 && local.length < 4;
    paintDropdown(local, [], needLive);
    if (liveTimer) clearTimeout(liveTimer);
    if (!needLive) return;
    var seq = ++liveSeq;
    liveTimer = setTimeout(function () {
      liveSearch(v).then(function (liveResults) {
        if (seq !== liveSeq || input.value !== v) return;
        paintDropdown(local, liveResults, false);
      });
    }, 350);
  }

  function choose(entry) {
    hideDropdown();
    if (!entry) return;
    input.value = entry.t;
    if (!entry.live) { renderResults(entry); return; }
    // Live entry: enrich, then recommend
    renderLoading(entry.t);
    liveMeta(entry).then(function (full) { renderResults(full); })
      .catch(function () {
        var minimal = entryFromSuggestion(entry);
        if (minimal.cast.length) renderResults(minimal);
        else {
          results.innerHTML =
            '<section class="notfound reveal">' +
              '<h2>' + esc(entry.t) + (entry.y ? " (" + entry.y + ")" : "") + "</h2>" +
              "<p>We found it on IMDb but couldn't load enough details to match it. You can still check it out:</p>" +
              '<a class="imdb-btn imdb-btn-inline" href="' + imdbUrl(entry) + '" target="_blank" rel="noopener">View on IMDb &#8599;</a>' +
            "</section>";
        }
      });
  }

  function submit() {
    var v = input.value.trim();
    if (!v) { input.focus(); return; }
    var base = exactMatch(v);
    if (base) { choose(base); return; }
    var m = findMatches(v);
    if (m.length) { choose(m[0]); return; }
    if (live.supported) {
      renderLoading(v);
      liveSearch(v).then(function (liveResults) {
        if (liveResults.length) choose(liveResults[0]);
        else renderNotFound(v);
      });
    } else renderNotFound(v);
  }

  input.addEventListener("input", onType);

  input.addEventListener("keydown", function (e) {
    var items = dropdown.querySelectorAll(".ac-item");
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault();
      activeIndex = (activeIndex + 1) % items.length;
      updateActive(items);
    } else if (e.key === "ArrowUp" && items.length) {
      e.preventDefault();
      activeIndex = (activeIndex - 1 + items.length) % items.length;
      updateActive(items);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeIndex >= 0 && acEntries[activeIndex]) choose(acEntries[activeIndex]);
      else submit();
    } else if (e.key === "Escape") {
      hideDropdown();
    }
  });

  function updateActive(items) {
    items.forEach(function (el, i) { el.classList.toggle("active", i === activeIndex); });
    if (items[activeIndex]) items[activeIndex].scrollIntoView({ block: "nearest" });
  }

  dropdown.addEventListener("click", function (e) {
    var btn = e.target.closest(".ac-item");
    if (!btn) return;
    choose(acEntries[+btn.dataset.i]);
  });

  document.addEventListener("click", function (e) {
    if (!e.target.closest(".search-wrap")) hideDropdown();
  });

  document.addEventListener("click", function (e) {
    var chip = e.target.closest("[data-title]");
    if (!chip) return;
    var base = exactMatch(chip.dataset.title) || findMatches(chip.dataset.title)[0];
    if (base) { input.value = base.t; choose(base); }
  });

  $("search-btn").addEventListener("click", submit);
})();
