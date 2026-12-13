# CLAUDE.md: mac-buyer-guide

Static MacBook buyer's guide. The source of truth is `data/*.csv`. `scripts/build.py` validates them and writes `site/data.json` (gitignored, built in CI). `site/` is deployed to GitHub Pages as is.

## Invariants
- **Every row cites a `source_id`** that exists in `sources.csv`. Never add a number without a source, and never guess. Leave the cell empty instead.
- Benchmark rows are **averages or medians**, never best runs. Use one row per source. The build computes the median across sources, using only the measured rows when there are any (an estimate counts only when nothing was measured).
- **CPU and GPU scores are per chip bin** (`chip_key`, e.g. `m3-max-16c40g`). Battery, noise, sustained performance and power are **per variant** (`{model_id}/{chip_key}`).
- The site's primary CPU and GPU metrics are **Geekbench 7** (`gb7_*`, from the official Geekbench Browser Mac chart). Never mix GB6 and GB7 values in one score or column.
- Prices are US / USD only, and every price has an `observed` date.
- Memory bandwidth is Apple's stated figure, cited in `chips.bandwidth_source_id` (never the computed 204.8-style value); keep a computed one only where Apple states none (M1, M3 Ultra).
- A value borrowed from another core configuration of the same chip (`chipScoreWithFallback()`) is always an estimate and is shown in italics with its origin (`estTitle()`) wherever it appears. Local AI values are scaled when borrowed: generation by memory bandwidth, prompt reading by GPU cores.
- Battery in rankings and the Upgrade tab is Apple's rating (every MacBook has one); measured runtimes are shown beside it, never mixed in.
- A new, refurbished or used price for something other than the base configuration is printed with that configuration (`priceCfg()`).
- No data is copied from bpetrynski's site (it has no license). Credit it only.
- ID conventions and every column are documented in `docs/schema.md`. Keep that file, `build.py`'s models and `tests/fixtures/valid/` in step whenever a column changes.

## UI
- Style is Swiss minimal: neutral surfaces and tokens at the top of `site/styles.css`. Type is Geist for text and Geist Mono for numbers in tables and charts, stat values and small labels (SIL OFL, from Google Fonts). Prices stay in Geist, because the mono comma reads as a space.
- Chips appear as chip tiles (`chipTile()` in app.js). Product images come from `data/images.csv`: Apple's own renders from the compare page, credited "© Apple Inc." on the Sources page (Lasha's decision, 2026-12-11; see docs/schema.md).
- The chart colours `--s1`…`--s4` (light and dark) are a validated colour-blind-safe palette. Do not change them. The tier colours come from them.
- Chips chart: tiles and points are linked (`linkTilesToChart()`): hover, focus or click a tile to highlight its point and show its tooltip, and hovering a point lights its tile with a soft glow in the tier colour (no pulse under `prefers-reduced-motion`). A click pins; a click on empty chart space unpins. A chip's point is its fastest bin, and on a tie a measured value wins over an estimate. Linear axes end 4% past the data (`tightMax`) with no line or label at that edge. When "Axis from 0" is off, the start label and line show only if the start falls on the tick grid. ECharts is 5.6.0 or later because `splitLine.showMinLine`/`showMaxLine` need it.
- Chips key takeaways (`chipTakeaways()`, rules in docs/schema.md): one fixed panel under the chart, computed from measured values only and independent of the chart's filters. "Show on chart" sets the metric and highlights the card's chips as a group (`tileGroup`); a group turns off the fade (`emphasis.focus` "none") so points in several series stay enlarged. `linkTilesToChart()` must run after the chart's last `setOption`, or the highlight is wiped. The cards lift on hover like the Find my Mac results.
- Table headers are pinned under the page header by `pinTableHeads()`. The horizontally scrolling `.table-wrap` becomes the sticky container for its own thead, and moving the real header from a scroll handler lags a frame (it jumps). So each wrapper sits in a `.thead-host`, next to a `.thead-float`: a natively sticky copy of the header row, with column widths copied from the real header, sideways scroll synced, and sorting clicks forwarded to the real cells. It shows only while the real header is under the page header. Compare is excluded, since its header holds the product photos.
- Liquid Glass layer (end of `site/styles.css`, plain CSS, no library): glass on the header, tabs, segmented controls, round buttons, buttons, chart tooltips, boxes (`.card`, `.ai-group`), sticky table headers, fields and small pills, over a faint fixed colour wash on `html`. Tables and the Compare sticky column stay solid. Every glass rule has a solid fallback for no `backdrop-filter`, `prefers-reduced-transparency` and `prefers-contrast: more`. A `backdrop-filter` box traps `position: fixed` children, so a box holding a floating element (the Compare button) goes without the blur.
- Icons are inline SVG, never emoji. Warning severity is shown by glyph, text label and colour together.
- Check 390, 768, 1024 and 1440 px in light and dark mode. There must be no horizontal page scroll and no console errors.

## Commands
- Tests: `.venv/bin/python -m pytest -q`
- Build: `.venv/bin/python scripts/build.py`. It must print `OK`. Review its WARN lines. A warning that prices are more than 45 days old means it is time for the monthly refresh (README, 'Refreshing prices'). It also stamps `?v=<content hash>` on `styles.css` and `app.js` in `site/index.html`; run it after any CSS or JS change and commit `index.html` with it (CI re-stamps on deploy anyway).
- Serve: `.venv/bin/python -m http.server 8000 -d site`

## Data collection notes
- WebFetch gets 403 from Geekbench Browser and opendata.blender.org. Geekbench Browser works in a real browser (Playwright MCP). Read its one page and do not loop.
- The Blender values are Notebookcheck's "Blender 5.3 GPU samples/min", not Blender Open Data medians.
- Reddit needs a login for automated fetches.
- Apple's current US prices (`market=msrp`): the Store pages `apple.com/shop/buy-mac/macbook-air|macbook-pro|macbook-pro-proled-xdr` embed a JSON map of config keys (e.g. `14inch-silver-standard-m5pro-15-16`) to `amount`, the base price for that chip bin. The Neo's price is only on `apple.com/mac/compare/`, as "From $".
- Swappa (used prices) shows a Cloudflare check first. Lasha clears it in the Playwright window, then the price-guide pages (`swappa.com/prices/<model-slug>`, listed on `swappa.com/prices`) read normally. Read one page per model; never bypass the check.
- Local AI data (`llm_*.csv`): model facts and file sizes come from the Hugging Face model cards and file trees. Sizes are in GB (10^9 bytes), all shards summed. Each model carries a quant ladder (Unsloth GGUF 2–8-bit, mlx-community MLX 3–8-bit; rules in docs/schema.md) read from the Hugging Face API file tree (`/api/models/<repo>/tree/main?recursive=true`), one source row per repo; every quant name must contain its bit width. `offload_gb` holds only Qwen4's n-gram table (the second shard of each Unsloth split GGUF, confirmed by Unsloth's guide); never estimate it for single-file or MLX quants. Scores are the Artificial Analysis Intelligence Index from its open-weights leaderboard, which uses a new, lower scale since late 2026; LiveBench and LMArena values were mostly not readable. Older models (Qwen3.5, Llama 3.x, gpt-oss-20b, Gemma 4 E2B/12B, Ministral 3, Qwen3 Coder Next; checked 2026-12-11) show "--" on the current scale, and Qwen3.6, GLM-4.7 Flash and Devstral Small 2 are not listed: leave them unscored and never use old-scale values. Speed rows are plain decoding only: drop runs with speculative decoding/MTP and runs that swapped to disk. Each row's note gives any assumed chip bin. The fit and speed model is documented at the end of docs/schema.md.
