# Data schema

All data lives in `data/*.csv` (UTF-8, comma-separated, header row, RFC 4180 quoting). `scripts/build.py` validates every file and writes `site/data.json`. **Every row carries a `source_id`** that must exist in `sources.csv`.

Conventions:
- Booleans are `true` / `false`. Unknown values are left empty, never guessed.
- Dates are `YYYY-MM-DD`, or `YYYY-MM` when only the month is known.
- Lists inside a cell are separated by `;`, for example `8;16;24`.
- Prices are US dollars, without `$` or thousands separators.

## IDs
| id | format | examples |
|---|---|---|
| `chip_id` | `{family}` or `{family}-{tier}` | `m1`, `m1-pro`, `m3-max`, `m5-ultra`, `a18-pro` |
| `chip_key` (one CPU/GPU bin) | `{chip_id}-{cpu}c{gpu}g` | `m1-8c7g`, `m1-8c8g`, `m3-pro-11c14g`, `m5-max-18c40g`, `a18-pro-6c5g` |
| `model_id` (one chassis generation) | `{line}{size}-{yyyy}` or `{line}{size}-{yyyy}-{mm}` when two models share a year and size | `mba13-2020`, `mba15-2023`, `mbp14-2021`, `mbp14-2023-01`, `mbp14-2023-11`, `mbp14-2026-03`, `mbp14-2026-10`, `neo13-2026` |
| `source_id` | short kebab slug | `apple-spec-mba13-2020`, `gb-mac-benchmarks`, `nbc-review-mbp14-m4pro` |

The `line` part of a `model_id` is `mba` for MacBook Air, `mbp` for MacBook Pro and `neo` for MacBook Neo. The size part is the marketed screen size rounded to an integer.

## Files

### sources.csv
`source_id, publisher, title, url, accessed`

### chips.csv (one row per chip, including desktop-only Ultras)
| column | meaning |
|---|---|
| family | `m1`..`m6`, `a18` |
| tier | `base` / `pro` / `max` / `ultra` / `a` |
| name | display name, e.g. `M3 Pro` |
| announced | date of first announcement |
| in_laptops | `false` for Ultras |
| process | e.g. `TSMC N5`, `TSMC N3B` |
| transistors_bn | billions; empty where no source states it (M4 Pro/Max, the M5 family, M6) |
| mem_type | e.g. `LPDDR4X-4266`, `LPDDR5X-9600`; empty for M6, which Apple has not specified |
| mem_bandwidth_gbs | peak memory bandwidth in GB/s, as Apple states it (Tech Specs or Newsroom, e.g. 200 not the computed 204.8). Apple gives none for the M1 (68.25, from the row's source) and only "over 800GB/s" for the M3 Ultra (819.2, from the row's source). The M6 is Apple's "up to 170GB/s"; its 16 GB configuration's 153 GB/s is in `chip_bins.bandwidth_by_ram` |
| bandwidth_source_id | optional: the source of `mem_bandwidth_gbs` when it is not the row's `source_id` (must exist in sources.csv) |
| max_ram_gb | most unified memory offered on this chip |
| neural_tops | Neural Engine TOPS as Apple states it, read from the row's source. In each Wikipedia comparison table, Pro and Max chips share their family's figure and Ultras have double. Empty for the M5 Ultra and M6: Apple gives core counts (32-core, Dual 16-core) but no TOPS. Not comparable across M3 → M4 (reportedly FP16 before, INT8 from M4); the Chips tab says so |
| hw_raytracing, mesh_shading, av1_decode | booleans. Checked on 2026-12-11 against the row's source and Apple's Tech Specs "Media Engine" and GPU lines (Mac Studio pages for the Ultras). M6 `mesh_shading` is empty: no Apple or Wikipedia text states it |
| prores_engines | count of ProRes engines; 0 if none |
| gpu_neural_accel | GPU Neural Accelerators: matrix units in every GPU core that speed up prompt processing for local AI. Apple's spec pages list them for M5 and later (M5 family, M6), and Apple's announcements for the M5 Ultra and M6. Not the Neural Engine |

### chip_bins.csv (every CPU/GPU core configuration sold in a MacBook, plus the top desktop Ultra bin)
`chip_key, chip_id, cpu_cores, cpu_super, cpu_p, cpu_e, gpu_cores, mem_bandwidth_gbs, source_id, bandwidth_by_ram`

`cpu_super` is 0 before M6, and `cpu_cores = cpu_super + cpu_p + cpu_e`.

`mem_bandwidth_gbs` is filled only when Apple gives a cut-down bin less bandwidth than its chip (e.g. M4 Max 14-core: 410 vs 546 GB/s); it then overrides `chips.mem_bandwidth_gbs` everywhere in the site, including the Local AI speed model. Leave it empty otherwise.

`bandwidth_by_ram` is filled only when Apple gives some RAM sizes of a bin other bandwidth, as `RAM:GB/s` pairs joined by `;` (M6: `16:153`, from its Tech Specs; 24 and 32 GB keep the chip's 170). The site uses it wherever a RAM size is known: Local AI speed predictions (the chosen RAM), and All models, Compare and Upgrade (each configuration's base RAM). The Chips chart and the takeaways keep the bin or chip figure (Apple's "up to").

### models.csv (one row per chassis generation)
| column | meaning |
|---|---|
| line | `air` / `pro` / `neo` |
| name | e.g. `MacBook Pro 14-inch (Nov 2023)` |
| size_in | marketed diagonal, e.g. `13.6`, `14.2`, `16.2` |
| discontinued | date it left Apple's lineup; empty if still sold |
| status | `shipping` / `discontinued` / `announced` / `rumored` |
| model_identifiers | e.g. `Mac15,3;Mac15,6`, separated by `;` |
| display_type | `ips` / `mini-led` / `oled`. Apple's spec pages say "Liquid Retina XDR" rather than mini-LED; Apple's 2021 MacBook Pro announcement (`apple-newsroom-mbp-2021-10`) says that panel is mini-LED, so every Liquid Retina XDR model is `mini-led`. "PROLED XDR" is `oled` |
| display_res | e.g. `3024x1964` |
| ppi, sdr_nits, hdr_nits | numbers; `hdr_nits` is empty if the display has no HDR |
| promotion | 120 Hz ProMotion |
| nano_texture_option | whether a nano-texture display can be ordered |
| notch | whether the display has a notch |
| webcam | `720p` / `1080p` / `12MP Center Stage` |
| colors | colour names, separated by `;` |
| thickness_cm | thickness in cm |
| wifi | e.g. `6`, `6E`, `7` |
| bluetooth | e.g. `5.0`, `5.3`, `6` |
| hdmi | `none` / `2.0` / `2.1` |
| sd_slot, magsafe, touch_id, has_fan | booleans |
| last_macos | the last macOS it gets, or `current` if the current macOS still supports it; empty if not checked yet (shown as "Unknown"). Checked against Apple's macOS 27 compatibility list (`apple-macos27-compat`, cited on the Sources page): every model is `current` |
| apple_intelligence | boolean |

### variants.csv (one row per model × CPU/GPU bin, i.e. what you actually buy)
| column | meaning |
|---|---|
| weight_kg | weight of this variant |
| battery_wh | battery capacity |
| rated_web_h, rated_video_h | Apple's claimed battery hours |
| tb_ports | number of Thunderbolt/USB-C ports |
| tb_version | `usb-c-10g` / `tb3` / `tb4` / `tb5` |
| max_ext_displays | maximum number of external displays with the lid open |
| base_ram_gb, ram_options | base RAM and every RAM option, separated by `;` |
| base_ssd_gb, ssd_options | base SSD and every SSD option, separated by `;` |
| launch_price_usd | US price of the cheapest configuration with this bin at launch |
| adapter_w | wattage of the power adapter in the box (for the base configuration) |

### benchmarks.csv (long format)
| column | meaning |
|---|---|
| subject_type | `chip` (a `chip_key`) or `variant` (`{model_id}/{chip_key}`) |
| subject_id | the `chip_key` or the `{model_id}/{chip_key}` pair |
| metric | one of the metrics listed below |
| value | number |
| unit | unit of the value |
| kind | `measured` / `estimate` |
| retrieved | date the value was read from the source |
| note | free text, e.g. "median of 412 results" |

Geekbench Browser pools a Mac's GPU options into one entry. A pooled CPU score applies to every bin with that CPU (`measured`). A pooled Metal score goes to the top bin only (`estimate`); when another source measured that bin, the build drops the estimate and publishes the measured median. If a bin has no entry of its own, it gets the CPU score of another bin with the same CPU, marked `estimate`, with the origin in `note`. Its Metal score stays empty unless a source measured that GPU option. Notebookcheck's processor pages are per CPU and also pool the GPU options, so their Cinebench 2024 median goes to every bin with that CPU (`measured`); a bin with less memory bandwidth than the tested one (M5 Max 32-core GPU) gets it as `estimate`. llama.cpp discussion 4167 lists results by GPU core count, so a row applies to every bin with that GPU (e.g. both 14-core-GPU M1 Pro bins).

Metrics, with their subject type and unit:
| metric | subject | unit | meaning |
|---|---|---|---|
| `gb6_single`, `gb6_multi` | chip | points | Geekbench 6 CPU |
| `gb6_metal` | chip | points | Geekbench 6 GPU (Metal) |
| `gb7_single`, `gb7_multi`, `gb7_metal` | chip | points | Geekbench 7 |
| `cb24_single`, `cb24_multi`, `cb24_gpu` | chip | points | Cinebench 2024 |
| `blender_median` | chip | points | Blender Open Data median score (Metal GPU) |
| `steel_nomad_light` | chip | points | 3DMark Steel Nomad Light |
| `llama_pp512`, `llama_tg128` | chip | tok/s | llama.cpp Llama 7B Q4_0, prompt and generation, from discussion #4167 |
| `sustained_pct` | variant | % | last run ÷ first run of a ~10-min Cinebench loop, × 100 |
| `battery_web_h`, `battery_video_h` | variant | h | measured battery runtime (Notebookcheck Wi-Fi v1.3 / video) |
| `noise_load_db` | variant | dB(A) | fan noise under maximum load |
| `power_load_w` | variant | W | maximum system power draw under load |

### prices.csv (US only)
| column | meaning |
|---|---|
| market | `msrp` (Apple's current US price, new) / `refurb` (Apple Certified Refurbished) / `used` |
| ram_gb, ssd_gb | the configuration priced; `used` rows are the base storage when Swappa lists it, else the smallest storage it lists |
| price_low_usd, price_high_usd | price range; equal when there is a single price |
| observed | date the price was seen |

`msrp` rows are Apple's price today for the cheapest configuration with that chip bin, read from the US Apple Store pages or the Mac compare page. They differ from `variants.launch_price_usd` when Apple changed prices after launch (June 2026). The site uses them for "New from Apple" and falls back to the launch price for a model on sale that has no `msrp` row. `ram_gb`/`ssd_gb` are empty when the page did not show the configuration. The Store data gives each price key memory and storage part numbers; when they match another key whose configuration is known, that configuration is filled in and the note says so.

`used` bands come from Swappa's price guide (one page per model): low and high are Swappa's average list price and average sale price for the matching processor and base storage. Swappa does not split listings by RAM, and bins that share a processor label (e.g. both M1 Max GPU bins) share one band; the row's `note` says which Swappa row was used.

How the site shows them: "Refurbished from" is the cheapest refurb listing in any configuration; "Used" uses the rows for the base storage, else the smallest storage listed, and the typical used price is the midpoint of that band. Whenever a new (`msrp`), refurb or used price is for something other than the variant's base configuration (more or less RAM or storage, nano-texture), the site prints that configuration under the price (`priceCfg()` in app.js), so it is never read as the base model's price.

### gotchas.csv
| column | meaning |
|---|---|
| applies_to | `model_id`, `chip_id`, `chip_key` or `model_id/chip_key` (one configuration) values, separated by `;`, or `*` for all. A row matches if any value matches, so use `model_id/chip_key` for "this chip in this model only" |
| severity | `info` / `warn` / `major` |
| title | short title |
| text | one or two plain sentences |

### images.csv (product images, one per Apple render)
| column | meaning |
|---|---|
| image_id | short id, e.g. `apple-air-13` |
| file | path under `site/`, `img/<name>.jpg\|png\|webp` (the build checks the file exists) |
| applies_to | `;`-separated `model_id`s. Each model has at most one image; the build warns about models with none |
| alt | alt text describing what the photo actually shows |
| fit | `contain` for renders on white (shown on a white tile in both themes), `cover` for photos with their own background |
| author, license, license_url | credit shown on the Sources page. `license` is `© Apple Inc.` (license_url empty) or an open licence: CC0, Public domain, CC BY x.y, CC BY-SA x.y (license_url required) |
| source_id | the page the image comes from, in `sources.csv` (`apple-compare-mac` for Apple renders) |

Images are Apple's silver front-view renders from the background images on `apple.com/mac/compare/` (`/v/mac/compare/…/images/overview/compare_macbook_*_silver__*_large_2x.jpg`), resized to 320 px wide. Lasha decided on 2026-12-11 to use them despite the takedown risk; they are credited "© Apple Inc." with a not-affiliated note. Where Apple reuses one render for several models (M2 to M4 Air, 2021 to 2024 Pro 14/16, M5 and M6 Pro 14), one row covers them all.

### llm_models.csv (open-weights language models for the Local AI tab)
| column | meaning |
|---|---|
| llm_id | lowercase slug, e.g. `qwen3-30b-a3b` |
| family, name | model family and display name |
| params_total_b | total parameters, billions (sets the RAM needed) |
| params_active_b | MoE only: parameters active per token, billions (sets the speed). Required when `arch` is `moe`. A looped model counts every pass: Inkling 2 Mini is 5.4, the card's "effective active" figure, not 3.4 |
| arch | `dense` or `moe` |
| license, released (YYYY-MM), context_k (max context, thousands of tokens), hf_repo | facts from the model card |

### llm_quants.csv (file sizes per quantization)
| column | meaning |
|---|---|
| llm_id, format (`gguf`\|`mlx`), quant | e.g. `gguf`, `Q4_K_M`; `mlx`, `4bit`. Unique per llm_id + format + quant |
| size_gb | total file size in GB (10^9 bytes), all shards summed, from the Hugging Face file list |
| offload_gb | optional: the part of the file that is a lookup table the runtime can leave on the SSD (the n-gram "engram" table of Qwen4 and Qwen3.8 Flash-Next). GGUF: the shard of an Unsloth split GGUF that holds only `per_layer_token_embd` (the last one up to 4-bit; the third of six in Flash-Next's 5-bit and larger files); in other GGUFs, the `per_layer_token_embd` tensor read from the GGUF header (tensor type and shape). MLX: the sum of the `ngram_embedding` tensors (weight, scales, biases) read from the safetensors headers of each shard. Above 0 and below size_gb. Fill it only from the file list or the headers, never estimate it |

The quant ladder per model: GGUF from Unsloth (`UD-Q2_K_XL`, `UD-Q3_K_XL`, `UD-IQ4_XS` or `IQ4_XS`, `UD-Q4_K_XL`, `UD-Q5_K_XL`, `UD-Q6_K_XL`, `UD-Q8_K_XL`), or bartowski's `Q2_K` … `Q8_0` where Unsloth has none, next to the LM Studio `Q4_K_M` and `Q8_0` files; MLX `3bit` … `8bit` from mlx-community (lmstudio-community where mlx-community has none). Only the main model file counts: no vision projector, draft/MTP model or imatrix, and a quant uploaded in two folders counts once. Models whose weights ship at 4 bits (gpt-oss, and DeepSeek V4.1 Flash above 2-bit) get no lower rungs, since those files barely shrink. The site reads the bit width from the quant name (`MXFP4` = 4, `6bit` = 6, else the digit after `Q`), so a new quant name must contain one.

### llm_scores.csv (quality)
| column | meaning |
|---|---|
| metric | `aa_index` (Artificial Analysis Intelligence Index v5.0.2, the one the site ranks by), `aa_index_v51` (the same index on v5.1, which its makers call not comparable: shown with a "v5.1" mark for models without an `aa_index`, never ranked or plotted), `lmarena_text`, `livebench` |
| value, observed | score and the date it was read; the site shows the median across sources |

### llm_agent_scores.csv (quality of one exact file)
From the Hugging Face [Local LLM Leaderboard](https://huggingface.co/spaces/OpenEvals/local-llm-leaderboard) (`index.json`, Local AI Intelligence Index v0.1 preview).
| column | meaning |
|---|---|
| llm_id, quant | the tested GGUF; must exist in `llm_quants` as `gguf`. Unique per llm_id + quant |
| index, ci_low, ci_high | the score (0–100) and its 95 % interval |
| deepswe, tb21 | its two halves: DeepSWE and Terminal-Bench 2.1. `index` is their mean |
| hf_repo | the repo of the file that was tested |
| observed, source_id | scores still move, so the date matters |

Only `official` llama.cpp rows at default effort, and only for the model revision we list: the leaderboard's DeepSeek V4.1 Flash is 1214 (ours is 1017) and its Qwen3.8 27B is a fine-tune, so neither is recorded. This is a different scale from `aa_index`; never mix them.

### llm_speed.csv (measured tokens/second on Apple silicon)
| column | meaning |
|---|---|
| chip_key, llm_id, quant | what was measured. A source naming only the chip gets its top bin, with "bin assumed" in note |
| runtime | `llama.cpp`, `mlx`, `ollama` or `lmstudio` |
| context | prompt length, if stated |
| pp_tps, tg_tps | prompt processing and generation speed; at least one is required |

How the site uses them (`renderAI()` in app.js):
- **Fit:** file size + a context allowance (1 GB + 8 % of the file at 8k tokens, 25 % at 32k) must be at most the default GPU memory limit, which is 2/3 of RAM up to 36 GB and 3/4 above. "Tight" means it fits under 90 % of RAM, which needs `iogpu.wired_limit_mb` raised.
- **Model files:** "Best that fits" (the default, GGUF or MLX) takes, per model, the biggest file of 3 to 8 bits that fits the default GPU limit; then a 2-bit file that fits; then the same two that are only "Tight"; else the smallest file ("Too big"). A 2-bit pick is labelled from its agent score: "holds up in tests" when it is inside the 95 % range of the best-scoring tested file of 3 bits or more, "loses quality in tests" when below it, "quality untested" when that file has no score. It never counts as the smartest model (stat or Find my Mac). The fixed choices (4-bit and 8-bit GGUF, 4-bit and 8-bit MLX) use one file everywhere. In "Which Mac for a model?", best that fits shows each Mac at its smallest RAM option holding a 4-bit or better file (3-bit, then 2-bit, where nothing bigger fits), with the biggest file that RAM holds.
- **Offloadable table (`offload_gb`):** a file fits if the whole file fits, or else if the rest of it (size_gb − offload_gb) does, with the table left on the SSD; such picks are tagged "n-gram table on SSD"; the tag's tooltip gives the llama.cpp flags for GGUF and names oMLX or Unsloth's MLX patch for MLX (plain mlx-lm and LM Studio load the whole file). The context allowance and the predicted speed always use the rest only, since the table is read a few rows per word.
- **Agent score column:** the file's own score, or in italics that of the nearest tested file with no more bits (GGUF tests also stand in for MLX files this way). When only bigger files were tested the cell stays empty. It never affects the ranking or Find my Mac.
- **What more RAM buys (`ramLadder()`):** each tested file sits at the smallest RAM option (of any MacBook) whose default GPU limit holds it at the chosen context; the line is the best score so far. Agent scores only.
- **Speed:** a measured `tg_tps` for the same chip bin, model, format and bit width wins (LM Studio rows with an MLX-style quant name such as `4bit` count as MLX; Ollama counts as GGUF). Otherwise tok/s ≈ k × bandwidth ÷ (file GB × active share). k is calibrated per bin from the `llama_tg128` benchmark (Llama 7B Q4_0, 3.56 GiB), using the median k for bins that have none. The Local AI note prints the median error of these predictions against every measured row.
- **First word (prompt reading):** prompt tokens (2k, 8k or 32k, never more than the context) ÷ prompt-reading speed. A measured `pp_tps` for the same chip bin, model, format and bit width wins. Otherwise pp ≈ chip compute ÷ active parameters, where chip compute = the bin's `llama_pp512` × 6.74 (Llama 7B's parameters, in billions). A bin without `llama_pp512` borrows the nearest bin of the same chip, scaled by GPU cores; the A18 Pro has none and shows no value. That raw estimate runs fast for MoE and slow for dense models, so it is divided by a per-`arch` factor, the median of raw ÷ measured over the `pp_tps` rows. This is reading speed for short prompts; very long documents read more slowly. The Local AI note prints the median error against every measured row. GPU Neural Accelerators (`chips.gpu_neural_accel`) are already reflected in the M5 and M6 `llama_pp512` results.
- **Find my Mac:** the "Local AI" factor is the highest `aa_index` among models whose best-fitting GGUF file of 3 bits or more fits and runs at 10 tok/s or more, in the RAM of the configuration being priced (the listed RAM of a new or refurbished price, else the base RAM, since resale guides do not split by RAM). The "RAM at this price" factor uses the same RAM, scaled against every RAM option sold, so a Mac is never credited with RAM its price does not include.


## Derived: Chips key takeaways

The Chips tab shows a fixed panel of takeaways, worked out by `chipTakeaways()` in app.js from the data at load. It does not follow the chart's metric, mode or axis settings. Only measured values count (estimates are skipped), and each chip uses its fastest bin. Laptop tiers are base, Pro and Max; a card is left out when its rule finds nothing.
- **Biggest jump:** the largest generation-over-generation gain in `gb7_multi` within one laptop tier.
- **Sidegrade / Step back:** the smallest such gain, if it is at most +3 % ("Step back" below −3 %). It adds the `gb7_metal` and `llama_tg128` drops and the `chips.mem_bandwidth_gbs` drop when the newer chip is lower.
- **Tier crossover (multi-core):** the newest Pro whose `gb7_multi` beats every older Max, plus the best older Pro the newest base chip passes.
- **Tier barely matters:** shown when, in every generation, the laptop tiers are within 10 % of each other on `gb7_single`.
- **Fastest single-core:** the top `gb7_single` chip, desktop Ultras included, against the best chip of another generation.
- **MacBook Neo:** the A18 Pro's `gb7_single` against the nearest base M chip, and its `gb7_multi` against the lowest base chip (or the nearest, if it is not below it).

"Show on chart" switches the chart to the card's metric in the By generation mode and highlights the card's chips (`tileGroup`).
