# CLAUDE.md: mac-buyer-guide

Static MacBook buyer's guide. The source of truth is `data/*.csv`. `scripts/build.py` validates them and writes `site/data.json` (gitignored, built in CI). `site/` is deployed to GitHub Pages as is.

## Invariants
- **Every row cites a `source_id`** that exists in `sources.csv`. Never add a number without a source, and never guess. Leave the cell empty instead.
- Benchmark rows are **averages or medians**, never best runs. Use one row per source. The build computes the median across sources.
- **CPU and GPU scores are per chip bin** (`chip_key`, e.g. `m3-max-16c40g`). Battery, noise, sustained performance and power are **per variant** (`{model_id}/{chip_key}`).
- The site's primary CPU and GPU metrics are **Geekbench 7** (`gb7_*`, from the official Geekbench Browser Mac chart). Never mix GB6 and GB7 values in one score or column.
- Prices are US / USD only, and every price has an `observed` date.
- No data is copied from bpetrynski's site (it has no license). Credit it only.
- ID conventions and every column are documented in `docs/schema.md`. Keep that file, `build.py`'s models and `tests/fixtures/valid/` in step whenever a column changes.

## UI
- Style is Swiss minimal: neutral surfaces, the system font stack (no web fonts), and tokens at the top of `site/styles.css`.
- The chart colours `--s1`…`--s4` (light and dark) are a validated colour-blind-safe palette. Do not change them. The tier colours come from them.
- Icons are inline SVG, never emoji. Warning severity is shown by glyph, text label and colour together.
- Check 390, 768, 1024 and 1440 px in light and dark mode. There must be no horizontal page scroll and no console errors.

## Commands
- Tests: `.venv/bin/python -m pytest -q`
- Build: `.venv/bin/python scripts/build.py`. It must print `OK`. Review its WARN lines.
- Serve: `.venv/bin/python -m http.server 8000 -d site`

## Data collection notes
- WebFetch gets 403 from Geekbench Browser and opendata.blender.org. Geekbench Browser works in a real browser (Playwright MCP). Read its one page and do not loop.
- The Blender values are Notebookcheck's "Blender 5.3 GPU samples/min", not Blender Open Data medians.
- Reddit needs a login for automated fetches.
- Swappa (used prices) shows a Cloudflare check first. Lasha clears it in the Playwright window, then the price-guide pages (`swappa.com/prices/<model-slug>`, listed on `swappa.com/prices`) read normally. Read one page per model; never bypass the check.
