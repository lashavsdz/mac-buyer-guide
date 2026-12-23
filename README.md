# MacBook Buyer's Guide (Apple Silicon)

An interactive, static buyer's guide for every Apple-silicon MacBook: Air and Pro from M1 (2020) to M6 (Oct 2026), plus the A18 Pro MacBook Neo.

It goes beyond CPU benchmarks:
- **GPU** scores (Geekbench 7 Metal, Blender, 3DMark)
- **Local-AI** speed (llama.cpp tok/s for reading the prompt and writing the answer, memory bandwidth, max RAM, GPU Neural Accelerators)
- **Battery life**: Apple's rating and measured runtimes
- **Thermals and noise**
- **Displays**
- **Ports and external-display limits**
- **Weight**
- **US prices**: Apple's price today, launch price, Apple Refurbished and used (bands from Swappa's price guide)
- **macOS support**
- A list of **gotchas** (e.g. base M1/M2 drive only one external display)

Views:
- **Find my Mac**: budget, use case and must-haves give a ranked list, with weights you can adjust and a plain-language "why" and "watch out" for each pick. Each metric is scaled from the weakest MacBook to the best. On phones the secondary filters fold away, and when nothing fits it names the cheapest match.
- **Chips**: one row per generation with chip tiles and a dot per tier, or a ranked chart, for any metric. Headline numbers (fastest chip, newest vs previous and vs M1) sit above it. You can use a log scale and show desktop Ultras for context.
- **All models**: sortable, filterable table of every model × chip configuration; tick up to four to compare.
- **Compare**: 2–4 configurations side by side, prices first, then performance, battery, display and the rest. The best value in each row is highlighted.
- **Upgrade from…**: how much faster each newer MacBook is than the one you own. Macs with the same chip and result share one row that lists every body with its cheapest price; sort by gain, gain per $1,000 or price. Metrics with no data for your Mac are greyed out, and you can include other chips of your own generation.An overview strip above the rows shows every result at once and jumps to its row.
- **Local AI**: which open-weights LLMs a Mac and RAM option can run, measured or predicted tokens/second against an intelligence index, the wait before the first word for a 2k, 8k or 32k-token prompt (much shorter on M5 and M6, whose GPU Neural Accelerators are marked with a star on chip tiles and a row in Compare), and the best-fitting file per model (the biggest quantization of 3 bits or more that fits the RAM, from 2 to 8 bits), which Macs can hold a given model (with the base price marked "+ RAM upgrade" where more memory is needed). That list is grouped like Upgrade: one row per chip, RAM size and speed, listing every body and price that shares it, with the full table under "Table view".
  It also shows an agent score for the exact file (Hugging Face's Local LLM Leaderboard) and a chart of the best tested score each Mac RAM size can hold.
- **Timeline** (each model links to Compare) and **Sources & method** (searchable source list).

Every number links to a public source and the date it was read. URL hashes make every view shareable; a link carries only the current tab's settings. `build.py` warns about sources no row or page links to.

## Layout

```
data/*.csv          source of truth (schema: docs/schema.md)
scripts/build.py    validates the CSVs → site/data.json (fails on bad ids, missing sources, wrong units) and stamps ?v=<hash> on styles.css/app.js in index.html
site/               static site: index.html, app.js, styles.css (vanilla JS + ECharts from CDN, Geist fonts from Google Fonts), img/ (Apple product renders, © Apple Inc., credited on the Sources page)
tests/              validator tests with a small fixture dataset
docs/               schema, research notes
```

## Run locally

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest -q
.venv/bin/python scripts/build.py          # writes site/data.json, re-stamps asset versions
.venv/bin/python -m http.server 8000 -d site
```

Then open http://localhost:8000.

## Updating data

1. Edit the CSVs in `data/`. Add the source to `sources.csv` first, then cite its `source_id`.
2. To add a new chip, add rows to `chips.csv` and `chip_bins.csv` (e.g. `m7`, `m7-12c12g`). Fill `chip_bins.mem_bandwidth_gbs` only when Apple gives a cut-down bin less bandwidth than its chip.
3. To add a new MacBook, add a row to `models.csv`, plus one `variants.csv` row per chip bin offered.
4. Benchmarks go in `benchmarks.csv`, one row per source × subject × metric. If several sources cover the same value, the build publishes the median and warns when they disagree by more than 10 %. Measured rows outrank estimates: an estimate only counts when no source measured that value.
5. Run `scripts/build.py`. It must print `OK`.

Pushing to `main` runs the tests and the build, then deploys `site/` to GitHub Pages (`.github/workflows/pages.yml`).

## Refreshing prices (monthly)

Used prices move every month, and Apple changes Store prices without notice. `scripts/build.py` warns when a market's prices are more than 45 days old (`PRICE_MAX_AGE_DAYS`). Refresh all three markets in one sitting:

1. **New (`msrp`).** The Apple Store pages `apple.com/shop/buy-mac/macbook-air`, `/macbook-pro` and `/macbook-pro-proled-xdr` embed a JSON map from config keys (e.g. `14inch-silver-standard-m5pro-15-16`) to `amount`, the base price of each chip bin. The Neo's price is on `apple.com/mac/compare/` only, as "From $". Update `price_low_usd`/`price_high_usd` and `observed`. When a new model replaces an old one, also add `discontinued` in `models.csv`.
2. **Refurbished (`refurb`).** `apple.com/shop/refurbished/mac/macbook-air` and `/macbook-pro`. Stock changes daily. Record what is listed, and delete rows for configurations that are gone.
3. **Used (`used`).** Read one Swappa price guide page per model (`swappa.com/prices/<model-slug>`, listed on `swappa.com/prices`). Swappa shows a Cloudflare check first, which a person has to clear in the browser. Never try to get around it.
4. Set `observed` to the day you read each page. Run the build and check that the stale-price warning is gone. Then look at Find with a few budgets: a big price move can change the picks.

## Refreshing Local AI scores (with the prices)

Read `index.json` from the [Local LLM Leaderboard](https://huggingface.co/spaces/OpenEvals/local-llm-leaderboard) Space and update `data/llm_agent_scores.csv` with a new `observed` date (and the date in the "What more RAM buys" text in `site/index.html`). Scores still move between reads. Check whether Artificial Analysis has scored more of our models on v5.1: once it covers most of them, move the ranking to it in one step.

## Credits

- Inspired by [bpetrynski's M-chip benchmark chart](https://bpetrynski.github.io/apple-m-chips-benchmarks/) and the r/mac chart by u/AlborzDesign. No data is copied from either. All values are re-collected from the sources listed in the guide.
- Not affiliated with Apple.
