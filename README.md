# 🎬 NextWatch

**Find your next favorite movie or series.**

Type a movie or series you love. NextWatch reads its DNA — style, feeling,
story, cast and director — and suggests similar titles to watch next.

- Type a **movie** → get **movie** suggestions
- Type a **series** → get **series** suggestions
- Every pick shows *why* it was chosen and links to its **IMDb** page

## How to run

No build, no install. Just open `index.html` in any browser,
or serve the folder:

```bash
cd nextwatch
python3 -m http.server 8000
# open http://localhost:8000
```

## How it works

The app ships with a curated library (200+ titles). When you pick a title,
every other title of the same kind is scored by:

| Signal | Weight |
|---|---|
| Shared style (genre) | +3 each |
| Shared topic | +2.5 each |
| Shared feeling (tone) | +2 each |
| Same director / creator | +4 |
| Shared cast member | +3 each |
| IMDb rating & same era | small bonus |

The top matches are shown with a friendly match % and plain-language reasons.

## Files

| File | What it is |
|---|---|
| `index.html` | The page |
| `styles.css` | Light-blue-on-black premium design |
| `app.js` | Search, autocomplete, similarity engine, rendering |
| `data-movies.js` | Movie library |
| `data-series.js` | Series library |
