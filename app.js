// NextWatch — find your next favorite movie or series
(function () {
  "use strict";

  var ALL = MOVIES.map(function (m) { m.type = "movie"; return m; })
    .concat(SERIES.map(function (s) { s.type = "series"; return s; }));

  // ---------- helpers ----------
  function norm(s) {
    return s.toLowerCase()
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9 ]/g, " ")
      .replace(/\s+/g, " ").trim();
  }

  function imdbUrl(item) {
    if (item.imdb) return "https://www.imdb.com/title/" + item.imdb + "/";
    return "https://www.imdb.com/find/?q=" + encodeURIComponent(item.t + " " + item.y);
  }

  function overlap(a, b) {
    if (!a || !b) return [];
    var bn = b.map(norm);
    return a.filter(function (x) { return bn.indexOf(norm(x)) !== -1; });
  }

  // ---------- search ----------
  function findMatches(query) {
    var q = norm(query);
    if (!q) return [];
    var starts = [], contains = [];
    ALL.forEach(function (item) {
      var t = norm(item.t);
      if (t === q || t.indexOf(q) === 0) starts.push(item);
      else if (t.indexOf(q) !== -1) contains.push(item);
    });
    return starts.concat(contains).slice(0, 8);
  }

  function exactMatch(query) {
    var q = norm(query);
    var hit = null;
    ALL.forEach(function (item) { if (norm(item.t) === q) hit = item; });
    return hit;
  }

  // ---------- recommendation engine ----------
  function similarity(base, other) {
    var reasons = [];
    var score = 0;

    var g = overlap(base.g, other.g);
    score += g.length * 3;

    var tone = overlap(base.tone, other.tone);
    score += tone.length * 2;
    if (tone.length >= 2) reasons.push("Same feeling: " + tone.slice(0, 2).join(", ").toLowerCase());
    else if (tone.length === 1) reasons.push("Feels " + tone[0].toLowerCase() + " too");

    var topic = overlap(base.topic, other.topic);
    score += topic.length * 2.5;
    if (topic.length) reasons.push("Also about " + topic.slice(0, 2).join(" and ").toLowerCase());

    if (base.dir && other.dir && norm(base.dir) === norm(other.dir)) {
      score += 4;
      reasons.push((base.type === "movie" ? "Same director: " : "Same creator: ") + other.dir);
    }

    var cast = overlap(base.cast, other.cast);
    if (cast.length) {
      score += cast.length * 3;
      reasons.push("You'll see " + cast.slice(0, 2).join(" and ") + " again");
    }

    if (g.length) reasons.push("Same style: " + g.slice(0, 2).join(", "));

    // small bonus for well-loved titles, tiny bonus for same era
    score += Math.max(0, (other.r - 7)) * 0.6;
    if (Math.abs(base.y - other.y) <= 8) score += 0.4;

    return { score: score, reasons: reasons.slice(0, 3) };
  }

  function recommend(base) {
    var pool = ALL.filter(function (o) {
      return o.type === base.type && norm(o.t) !== norm(base.t);
    });
    var scored = pool.map(function (o) {
      var sim = similarity(base, o);
      return { item: o, score: sim.score, reasons: sim.reasons };
    }).filter(function (r) { return r.score > 2.5; });

    scored.sort(function (a, b) { return b.score - a.score; });
    var top = scored.slice(0, 6);
    if (!top.length) return top;

    var max = top[0].score;
    top.forEach(function (r) {
      // friendly match percentage
      r.match = Math.round(Math.min(98, Math.max(60, (r.score / max) * 98)));
    });
    return top;
  }

  // ---------- rendering ----------
  var $ = function (id) { return document.getElementById(id); };
  var input = $("search-input");
  var dropdown = $("autocomplete");
  var results = $("results");
  var hero = $("hero");

  function chips(list, cls) {
    return list.map(function (x) {
      return '<span class="chip ' + cls + '">' + x + "</span>";
    }).join("");
  }

  function typeBadge(item) {
    return '<span class="badge ' + (item.type === "movie" ? "badge-movie" : "badge-series") + '">' +
      (item.type === "movie" ? "Movie" : "Series") + "</span>";
  }

  function renderAnalysis(base) {
    return (
      '<section class="analysis reveal">' +
        '<p class="analysis-kicker">Because you like</p>' +
        '<div class="analysis-head">' +
          '<h2>' + base.t + ' <span class="year">(' + base.y + ')</span></h2>' +
          typeBadge(base) +
        "</div>" +
        '<p class="analysis-desc">' + base.d + "</p>" +
        '<div class="analysis-grid">' +
          '<div class="analysis-block"><h4>Style</h4><div>' + chips(base.g, "chip-style") + "</div></div>" +
          '<div class="analysis-block"><h4>Feels like</h4><div>' + chips(base.tone, "chip-tone") + "</div></div>" +
          '<div class="analysis-block"><h4>About</h4><div>' + chips(base.topic, "chip-topic") + "</div></div>" +
          '<div class="analysis-block"><h4>' + (base.type === "movie" ? "Director" : "Created by") + " &amp; stars</h4>" +
            '<div>' + chips([base.dir].concat(base.cast.slice(0, 2)), "chip-people") + "</div></div>" +
        "</div>" +
      "</section>"
    );
  }

  function renderCard(rec, i) {
    var it = rec.item;
    var initials = it.t.split(" ").slice(0, 2).map(function (w) { return w[0]; }).join("");
    return (
      '<article class="card reveal" style="animation-delay:' + (i * 70) + 'ms">' +
        '<div class="card-top">' +
          '<div class="poster">' + initials + "</div>" +
          '<div class="card-title-wrap">' +
            '<div class="card-badges">' + typeBadge(it) +
              '<span class="match">' + rec.match + "% match</span></div>" +
            '<h3>' + it.t + ' <span class="year">(' + it.y + ')</span></h3>' +
            '<div class="rating">★ ' + it.r.toFixed(1) + ' <span class="rating-site">on IMDb</span></div>' +
          "</div>" +
        "</div>" +
        '<p class="card-desc">' + it.d + "</p>" +
        (rec.reasons.length
          ? '<div class="why"><h5>Why we picked it</h5><ul>' +
            rec.reasons.map(function (r) { return "<li>" + r + "</li>"; }).join("") +
            "</ul></div>"
          : "") +
        '<a class="imdb-btn" href="' + imdbUrl(it) + '" target="_blank" rel="noopener">' +
          "View on IMDb &#8599;</a>" +
      "</article>"
    );
  }

  function renderResults(base) {
    var recs = recommend(base);
    var label = base.type === "movie" ? "movies" : "series";
    results.innerHTML =
      renderAnalysis(base) +
      '<h2 class="results-title reveal">' +
        (recs.length ? "Your next " + label : "Hmm, nothing close enough yet") +
      "</h2>" +
      '<div class="grid">' + recs.map(renderCard).join("") + "</div>";
    hero.classList.add("compact");
    results.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderNotFound(query) {
    var popular = ["Inception", "Breaking Bad", "Interstellar", "Stranger Things", "Parasite", "Friends"];
    results.innerHTML =
      '<section class="notfound reveal">' +
        "<h2>We couldn't find \"" + query.replace(/</g, "&lt;") + '"</h2>' +
        "<p>We're still growing our library. Try one of these instead:</p>" +
        '<div class="suggest-chips">' +
        popular.map(function (t) {
          return '<button class="chip chip-suggest" data-title="' + t + '">' + t + "</button>";
        }).join("") +
        "</div>" +
      "</section>";
    hero.classList.add("compact");
  }

  // ---------- autocomplete ----------
  var activeIndex = -1;

  function showDropdown(matches) {
    if (!matches.length) { hideDropdown(); return; }
    activeIndex = -1;
    dropdown.innerHTML = matches.map(function (m, i) {
      return (
        '<button class="ac-item" data-i="' + i + '">' +
          '<span class="ac-title">' + m.t + ' <span class="year">(' + m.y + ")</span></span>" +
          typeBadge(m) +
        "</button>"
      );
    }).join("");
    dropdown.dataset.titles = JSON.stringify(matches.map(function (m) { return m.t; }));
    dropdown.classList.add("open");
  }

  function hideDropdown() {
    dropdown.classList.remove("open");
    dropdown.innerHTML = "";
    delete dropdown.dataset.titles;
    activeIndex = -1;
  }

  function choose(title) {
    var base = exactMatch(title);
    if (!base) { renderNotFound(title); return; }
    input.value = base.t;
    hideDropdown();
    renderResults(base);
  }

  input.addEventListener("input", function () {
    showDropdown(findMatches(input.value));
  });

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
      var titles = dropdown.classList.contains("open") && dropdown.dataset.titles
        ? JSON.parse(dropdown.dataset.titles) : [];
      if (activeIndex >= 0 && titles[activeIndex]) choose(titles[activeIndex]);
      else if (exactMatch(input.value)) choose(input.value);
      else if (titles.length) choose(titles[0]);
      else if (input.value.trim()) renderNotFound(input.value.trim());
    } else if (e.key === "Escape") {
      hideDropdown();
    }
  });

  function updateActive(items) {
    items.forEach(function (el, i) {
      el.classList.toggle("active", i === activeIndex);
    });
    if (items[activeIndex]) items[activeIndex].scrollIntoView({ block: "nearest" });
  }

  dropdown.addEventListener("click", function (e) {
    var btn = e.target.closest(".ac-item");
    if (!btn) return;
    var titles = JSON.parse(dropdown.dataset.titles || "[]");
    choose(titles[+btn.dataset.i]);
  });

  document.addEventListener("click", function (e) {
    if (!e.target.closest(".search-wrap")) hideDropdown();
  });

  // popular quick-pick chips under the search bar + not-found suggestions
  document.addEventListener("click", function (e) {
    var chip = e.target.closest("[data-title]");
    if (chip) choose(chip.dataset.title);
  });

  $("search-btn").addEventListener("click", function () {
    var v = input.value.trim();
    if (!v) { input.focus(); return; }
    var base = exactMatch(v);
    if (base) { choose(base.t); return; }
    var m = findMatches(v);
    if (m.length) choose(m[0].t);
    else renderNotFound(v);
  });
})();
