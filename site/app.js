"use strict";

// ---------- metric registry ----------
// Chip metrics come from benchmarks (subject = chip_key) or chips.csv (spec:*).
const CHIP_METRICS = {
  gb7_single: { label: "CPU single-core · Geekbench 7", short: "CPU 1-core" },
  gb7_multi: { label: "CPU multi-core · Geekbench 7", short: "CPU multi" },
  gb7_metal: { label: "GPU · Geekbench 7 Metal", short: "GPU (Metal)" },
  gb6_single: { label: "CPU single-core · Geekbench 6", short: "GB6 1-core" },
  gb6_multi: { label: "CPU multi-core · Geekbench 6", short: "GB6 multi" },
  gb6_metal: { label: "GPU · Geekbench 6 Metal", short: "GB6 Metal" },
  cb24_single: { label: "CPU single-core · Cinebench 2024", short: "CB24 1-core" },
  cb24_multi: { label: "CPU multi-core · Cinebench 2024", short: "CB24 multi" },
  cb24_gpu: { label: "GPU · Cinebench 2024", short: "CB24 GPU" },
  blender_median: { label: "GPU 3D rendering · Blender 5.3 (samples/min)", short: "Blender" },
  steel_nomad_light: { label: "GPU gaming · 3DMark Steel Nomad Light", short: "Steel Nomad L" },
  llama_tg128: { label: "Local AI · llama.cpp generation (7B Q4_0)", short: "LLM tok/s", unit: "tok/s" },
  llama_pp512: { label: "Local AI · llama.cpp prompt processing (7B Q4_0)", short: "LLM prompt tok/s", unit: "tok/s" },
  "spec:mem_bandwidth_gbs": { label: "Memory bandwidth (GB/s)", short: "Bandwidth", unit: "GB/s" },
  "spec:neural_tops": { label: "Neural Engine (TOPS)", short: "NE TOPS", unit: "TOPS" },
};
const VARIANT_METRICS = {
  battery_web_h: { label: "Battery, web browsing (measured)", short: "Battery web", unit: "h" },
  battery_video_h: { label: "Battery, video (measured)", short: "Battery video", unit: "h" },
  sustained_pct: { label: "Sustained CPU (10-min loop)", short: "Sustained", unit: "%" },
  noise_load_db: { label: "Fan noise at full load", short: "Noise", unit: "dB(A)", lower: true },
  power_load_w: { label: "Power draw at full load", short: "Power", unit: "W", lower: true },
};

// Composite scoring factors: each maps a variant to a number (higher = better unless lower).
const FACTORS = {
  cpu1: { label: "CPU single-core", get: v => v.m.gb7_single?.value ?? null },
  cpuN: { label: "CPU multi-core", get: v => v.m.gb7_multi?.value ?? null },
  gpu: { label: "GPU", get: v => v.m.gb7_metal?.value ?? null },
  // RAM and local AI are judged on the configuration being priced, not on the most RAM you could order.
  ai: { label: "Local AI (smartest model it runs)", get: (v, pr) => aiCapability(v, priceRam(v, pr?.mk)), range: () => variants.flatMap(v => v.ramOpts.map(r => aiCapability(v, r))) },
  ram: { label: "RAM at this price", get: (v, pr) => priceRam(v, pr?.mk), range: () => variants.flatMap(v => v.ramOpts) },
  battery: { label: "Battery life (Apple rating)", get: v => v.batteryH ?? null },
  light: { label: "Light weight", get: v => v.weight_kg ?? null, lower: true },
  display: { label: "Display quality", get: v => displayScore(v.model) },
  sustained: { label: "Sustained performance", get: v => v.m.sustained_pct?.value ?? null },
};
const USES = {
  everyday: { label: "Study, office, browsing", w: { cpu1: 25, battery: 35, light: 25, cpuN: 10, display: 5 } },
  dev: { label: "Software development", w: { cpuN: 30, cpu1: 25, ram: 20, battery: 15, light: 10 } },
  photo: { label: "Photo & video editing", w: { cpuN: 25, gpu: 25, display: 20, ram: 15, battery: 15 } },
  three_d: { label: "3D, gaming, GPU work", w: { gpu: 50, cpuN: 15, ram: 15, sustained: 10, display: 10 } },
  llm: { label: "Local AI / LLMs", w: { ai: 60, ram: 25, cpuN: 15 } },
};

const TIER = {
  base: { label: "Base", color: "--s1" },
  pro: { label: "Pro", color: "--s2" },
  max: { label: "Max", color: "--s3" },
  ultra: { label: "Ultra (desktop)", color: "--ink-2" },
  a: { label: "A-series (Neo)", color: "--ink-2" },
};
const FAMILIES = ["m1", "m2", "m3", "m4", "m5", "m6"];
const SLOTS = ["--s1", "--s2", "--s3", "--s4"];

// ---------- helpers ----------
const $ = sel => document.querySelector(sel);
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const NF = [0, 1, 2].map(d => new Intl.NumberFormat("en-US", { maximumFractionDigits: d }));
// Fewer decimals as values grow: 3,552 points, 15.5 h, 1.24 kg.
const nf = { format: x => NF[Math.abs(x) >= 100 ? 0 : Math.abs(x) >= 10 ? 1 : 2].format(x) };
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (x, unit) => x == null ? '<span class="na">—</span>' : `${nf.format(x)}${unit ? `<span class="muted"> ${unit}</span>` : ""}`;
const median = a => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const byKey = (rows, k) => Object.fromEntries(rows.map(r => [r[k], r]));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function displayScore(m) {
  if (!m) return null;
  let s = 0.4;
  if (m.display_type === "mini-led") s += 0.3;
  if (m.display_type === "oled") s += 0.4;
  if (m.promotion) s += 0.15;
  if (m.hdr_nits) s += 0.1;
  if (m.ppi && m.ppi >= 250) s += 0.05;
  return Math.min(s, 1);
}

// ---------- data model ----------
let D, chips, bins, models, scores, variants, variantById, sourcesById, imageByModel;

const lcFirst = s => /^[A-Z]{2}/.test(s) ? s : s[0].toLowerCase() + s.slice(1);
function modelShort(m) {
  const line = { air: "Air", pro: "Pro", neo: "Neo" }[m.line];
  const size = Math.floor(m.size_in);
  const [y, mo] = m.announced.split("-");
  const sameYear = D.models.filter(o => o.line === m.line && Math.floor(o.size_in) === size && o.announced.startsWith(y)).length > 1;
  return `${line} ${size}″${m.display_type === "oled" ? " OLED" : ""} ${sameYear ? MONTHS[+mo - 1] + " " : ""}${y}`;
}
function binLabel(b) {
  const c = chips[b.chip_id];
  return `${c ? c.name : b.chip_id} ${b.cpu_cores}C/${b.gpu_cores}G`;
}

function chipScore(chipKey, metric) {
  if (metric.startsWith("spec:")) {
    const b = bins[chipKey]; const c = b && chips[b.chip_id];
    const own = metric === "spec:mem_bandwidth_gbs" && b?.mem_bandwidth_gbs != null;
    const v = own ? b.mem_bandwidth_gbs : c?.[metric.slice(5)];
    return v == null ? null : { value: v, kind: "measured", sources: [own ? b.source_id : c.source_id] };
  }
  return scores[chipKey]?.[metric] ?? null;
}

// A cut-down bin can have less bandwidth than its chip (M4 Max 14-core: 410 vs 546 GB/s), and a RAM size can have less
// than its bin (M6 with 16 GB: 153 vs 170 GB/s, bandwidth_by_ram "16:153"). Without a RAM size: the bin's figure.
function binBw(chipKey, ram) {
  const b = bins[chipKey];
  const byRam = ram != null && b?.bandwidth_by_ram ? b.bandwidth_by_ram.split(";").map(p => p.split(":").map(Number)).find(([r]) => r === ram) : null;
  return byRam ? byRam[1] : b?.mem_bandwidth_gbs ?? chips[b?.chip_id]?.mem_bandwidth_gbs ?? null;
}

// Value for a bin, falling back to another bin of the same chip (marked approximate).
// Local AI scales with the hardware it depends on: generation with memory bandwidth, prompt reading with GPU cores.
function chipScoreWithFallback(chipKey, metric) {
  const direct = chipScore(chipKey, metric);
  if (direct) return direct;
  const b = bins[chipKey];
  if (!b) return null;
  const siblings = D.chip_bins.filter(o => o.chip_id === b.chip_id && o.chip_key !== chipKey)
    .map(o => ({ o, s: chipScore(o.chip_key, metric) })).filter(x => x.s)
    .sort((x, y) => Math.abs(x.o.gpu_cores - b.gpu_cores) - Math.abs(y.o.gpu_cores - b.gpu_cores));
  if (!siblings.length) return null;
  const { o, s } = siblings[0];
  const scale = metric === "llama_tg128" ? (binBw(chipKey) && binBw(o.chip_key) ? binBw(chipKey) / binBw(o.chip_key) : null)
    : metric === "llama_pp512" ? b.gpu_cores / o.gpu_cores : 1;
  if (scale == null) return null;
  return { ...s, value: s.value * scale, kind: "estimate", via: o.chip_key };
}

// Typical used price: midpoint of the bands for the base storage, else for the smallest storage listed.
// Resale guides split by storage only, so RAM is never part of a used price.
function usedPick(rows, baseSsd) {
  if (!rows.length) return [];
  const tier = rows.some(p => p.ssd_gb === baseSsd) ? baseSsd : Math.min(...rows.map(p => p.ssd_gb ?? Infinity));
  return rows.filter(p => (p.ssd_gb ?? Infinity) === tier);
}
const usedTypical = rows => median(rows.map(p => (p.price_low_usd + p.price_high_usd) / 2));
// What a new, refurbished or used price is for, when that is not the base configuration (empty when it is).
function priceCfg(v, mk) {
  const r = mk === "refurb" ? v.price.refurbRow : mk === "used" ? v.price.usedRows[0] : mk === "msrp" ? v.price.msrpRow : null;
  if (!r) return "";
  return [mk === "refurb" && r.ram_gb && r.ram_gb !== v.base_ram_gb ? `${r.ram_gb} GB` : null,
    r.ssd_gb && r.ssd_gb !== v.base_ssd_gb ? ssdLabel(r.ssd_gb) : null,
    mk === "refurb" && /nano-texture/.test(r.note ?? "") ? "nano-texture" : null].filter(Boolean).join(" · ");
}
// RAM of the configuration a price is for: the listed RAM for new and refurbished, the base RAM otherwise
// (resale guides do not split by RAM).
function priceRam(v, mk) {
  const r = mk === "refurb" ? v.price.refurbRow : mk === "msrp" ? v.price.msrpRow : null;
  return r?.ram_gb ?? v.base_ram_gb;
}
function priceSsd(v, mk) {
  const r = mk === "refurb" ? v.price.refurbRow : mk === "msrp" ? v.price.msrpRow : mk === "used" ? v.price.usedRows[0] : null;
  return r?.ssd_gb ?? v.base_ssd_gb;
}
const cfgHtml = (v, mk) => { const t = priceCfg(v, mk); return t ? `<span class="cfg">${esc(t)}</span>` : ""; };

function buildModel() {
  chips = byKey(D.chips, "chip_id");
  bins = byKey(D.chip_bins, "chip_key");
  models = byKey(D.models, "model_id");
  sourcesById = byKey(D.sources, "source_id");
  imageByModel = {};
  for (const im of D.images ?? []) for (const id of im.applies_to.split(";")) imageByModel[id] = im;
  scores = {};
  for (const s of D.scores) (scores[s.subject_id] ??= {})[s.metric] = s;

  variants = D.variants.filter(v => models[v.model_id] && bins[v.chip_key]).map(v => {
    const model = models[v.model_id], bin = bins[v.chip_key], chip = chips[bin.chip_id];
    const id = `${v.model_id}/${v.chip_key}`;
    const m = {};
    for (const k of Object.keys(CHIP_METRICS)) { const s = chipScoreWithFallback(v.chip_key, k); if (s) m[k] = s; }
    for (const k of Object.keys(VARIANT_METRICS)) { const s = scores[id]?.[k]; if (s) m[k] = s; }
    const prices = D.prices.filter(p => p.model_id === v.model_id && p.chip_key === v.chip_key);
    const refurb = prices.filter(p => p.market === "refurb");
    const used = usedPick(prices.filter(p => p.market === "used"), v.base_ssd_gb);
    const now = prices.filter(p => p.market === "msrp");
    const onSale = model.status === "shipping" || model.status === "announced";
    const ramOpts = (v.ram_options ?? String(v.base_ram_gb)).split(";").map(Number);
    return {
      ...v, id, model, bin, chip, m,
      label: `${modelShort(model)} · ${binLabel(bin)}`,
      tier: chip?.tier ?? "base",
      year: +model.announced.slice(0, 4),
      maxRam: Math.max(...ramOpts),
      ramOpts,
      // Scores and rankings use Apple's rating: every MacBook has one, while measured runs cover only some, and
      // mixing the two would make near-identical Macs look hours apart. Measured hours are shown on their own.
      batteryH: v.rated_web_h ?? null,
      supported: model.last_macos === "current" ? true : model.last_macos ? false : null,
      current: onSale,
      price: {
        // Apple's current price; the launch price only when no current price was recorded.
        msrp: onSale ? (now.length ? Math.min(...now.map(p => p.price_low_usd)) : v.launch_price_usd ?? null) : null,
        msrpRow: onSale && now.length ? now.reduce((a, b) => b.price_low_usd < a.price_low_usd ? b : a) : null,
        launch: v.launch_price_usd ?? null,
        refurb: refurb.length ? Math.min(...refurb.map(p => p.price_low_usd)) : null,
        refurbRow: refurb.length ? refurb.reduce((a, b) => b.price_low_usd < a.price_low_usd ? b : a) : null,
        refurbRows: refurb,
        used: used.length ? usedTypical(used) : null,
        usedBand: used.length ? [Math.min(...used.map(p => p.price_low_usd)), Math.max(...used.map(p => p.price_high_usd))] : null,
        usedRows: used,
      },
    };
  }).sort((a, b) => a.model.announced.localeCompare(b.model.announced) || a.label.localeCompare(b.label));
  variantById = byKey(variants, "id");
}

function gotchasFor(v) {
  const keys = new Set([v.id, v.model_id, v.chip_key, v.bin.chip_id]);
  const out = D.gotchas.filter(g => g.applies_to === "*" || g.applies_to.split(";").some(t => keys.has(t)));
  if (v.supported === false) out.push({ severity: "major", title: "No longer gets macOS updates", text: `Last supported macOS: ${v.model.last_macos}.` });
  return out;
}
// Severity is carried by glyph shape and a text label as well as colour.
const SEVERITY = {
  info: { label: "Note", path: "M12 11v6M12 7h.01" },
  warn: { label: "Caution", path: "M12 6v7M12 17h.01" },
  major: { label: "Important", path: "M7 7l10 10M17 7 7 17" },
};
function gotchaHtml(g, compact = false) {
  const sev = SEVERITY[g.severity] ?? SEVERITY.info;
  const icon = `<span class="icon" role="img" aria-label="${sev.label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${sev.path}"/></svg></span>`;
  const src = g.source_id && sourcesById[g.source_id] ? ` <a href="${esc(sourcesById[g.source_id].url)}" target="_blank" rel="noopener">Source</a>` : "";
  if (compact) return `<details class="gotcha ${g.severity}"><summary>${icon}<strong>${esc(g.title)}</strong></summary><p>${esc(g.text)}${src}</p></details>`;
  return `<div class="gotcha ${g.severity}">${icon}<span><strong>${esc(g.title)}.</strong> ${esc(g.text)}${src}</span></div>`;
}
// Chip tile: family name with the tier underneath and a tier-coloured base strip.
// Four-point star on chips whose GPU cores carry Neural Accelerators (M5 and later).
const NA_MARK = `<svg class="na-mark" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 0 6.1 3.9 10 5 6.1 6.1 5 10 3.9 6.1 0 5 3.9 3.9Z"/></svg>`;
function chipTile(chip, cls = "") {
  if (!chip) return "";
  const [fam, ...rest] = chip.name.split(" ");
  const tier = rest.join(" ");
  const na = chip.gpu_neural_accel;
  return `<span class="chip-tile ${cls}" style="--tc:var(${TIER[chip.tier]?.color ?? "--ink-2"})" title="${esc(chip.name)}${na ? " · GPU Neural Accelerators" : ""}"><b>${esc(fam)}</b>${tier ? `<small>${esc(tier)}</small>` : ""}${na ? NA_MARK : ""}</span>`;
}
function photo(m, cls = "") {
  const im = m && imageByModel[m.model_id];
  if (!im) return `<span class="photo ${cls} none" aria-hidden="true"></span>`;
  return `<img class="photo ${cls} ${im.fit}" src="${esc(im.file)}" alt="${esc(im.alt)}" width="160" height="${im.fit === "contain" ? 100 : 120}" loading="lazy" decoding="async">`;
}
const gainTxt = r => r >= 2 ? `${(Math.round(r * 10) / 10).toFixed(1)}×` : `${r >= 1 ? "+" : "−"}${Math.abs(Math.round((r - 1) * 100))}%`;
const ssdLabel = gb => gb >= 1024 ? `${gb / 1024} TB` : `${gb} GB`;

// ---------- URL hash state ----------
const state = { view: "find" };
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  for (const [k, v] of p) state[k] = v;
}
// Settings stay in memory for every tab, but the URL carries only the current tab's, so shared links stay short.
const VIEW_KEYS = {
  find: /^(budget|market|use|size|ram|disp|fan|sup|fsort|w_.+)$/, chips: /^c(m|mode|zero|log|ultra)$/,
  models: /^m(q|line|tier|year|cur|sort|dir)$/, compare: /^ids$/, upgrade: /^u(cur|m|scope|sort|same)$/,
  ai: /^ai(v|r|q|ctx|l|scope|p)$/, timeline: /^$/, sources: /^sq$/,
};
function writeHash(push = false) {
  const p = new URLSearchParams(), keep = VIEW_KEYS[state.view];
  for (const [k, v] of Object.entries(state)) if (v !== "" && v != null && (k === "view" || keep?.test(k))) p.set(k, v);
  const url = "#" + p.toString();
  if (url !== location.hash) history[push ? "pushState" : "replaceState"](null, "", url);
}
function setView(view, push = false) {
  const changed = state.view !== view;
  state.view = view;
  document.querySelectorAll("nav.tabs button").forEach(b => b.setAttribute("aria-selected", b.dataset.view === view));
  revealTab();
  document.querySelectorAll("section.view").forEach(s => s.hidden = s.id !== `view-${view}`);
  writeHash(push && changed);
  RENDER[view]?.();
  if (changed) window.scrollTo({ top: 0, behavior: "instant" });
}

// On narrow screens keep the selected tab in view and fade only the edges that hide more tabs.
function tabFade() {
  const n = $("nav.tabs");
  n.classList.toggle("more-l", n.scrollLeft > 2);
  n.classList.toggle("more-r", n.scrollLeft + n.clientWidth < n.scrollWidth - 2);
}
function revealTab() {
  const n = $("nav.tabs"), b = n.querySelector('[aria-selected="true"]');
  if (b && (b.offsetLeft < n.scrollLeft || b.offsetLeft + b.offsetWidth > n.scrollLeft + n.clientWidth)) n.scrollLeft = b.offsetLeft - 24;
  tabFade();
}

// ---------- charts ----------
const charts = {};
function chart(id) {
  const el = document.getElementById(id);
  if (!charts[id]) charts[id] = echarts.init(el, null, { renderer: "svg" });
  return charts[id];
}
window.addEventListener("resize", () => Object.values(charts).forEach(c => c.resize()));
function baseOpts() {
  const ink2 = css("--ink-2"), grid = css("--grid"), axis = css("--axis");
  return {
    textStyle: { fontFamily: css("--font"), color: ink2 },
    animationDuration: 300,
    tooltip: {
      backgroundColor: css("--surface"), borderColor: css("--border"), textStyle: { color: css("--ink"), fontSize: 13 },
      // Glass tooltip; extraCssText comes after ECharts' own background, so it wins.
      extraCssText: "box-shadow: inset 0 1px 0 var(--glass-hi), 0 8px 24px rgba(0,0,0,.14); border-radius: 12px; background-color: color-mix(in srgb, var(--surface) 78%, transparent) !important; backdrop-filter: blur(18px) saturate(180%); -webkit-backdrop-filter: blur(18px) saturate(180%);",
    },
    axisCommon: {
      axisLine: { lineStyle: { color: axis } }, axisTick: { show: false },
      splitLine: { lineStyle: { color: grid, width: 1 } }, axisLabel: { color: ink2, fontFamily: css("--font-mono"), fontSize: 11 },
    },
  };
}

// ---------- view: chips ----------
function chipMetricsAvailable() {
  return Object.keys(CHIP_METRICS).filter(k => D.chip_bins.some(b => chipScore(b.chip_key, k)));
}
// End a linear axis just past the data instead of at the next round number.
const tightMax = log => log ? undefined : v => v.max * 1.04;
function topBinScore(chipId, metric) {
  const cands = D.chip_bins.filter(b => b.chip_id === chipId).map(b => ({ b, s: chipScore(b.chip_key, metric) })).filter(x => x.s);
  cands.sort((x, y) => y.s.value - x.s.value || (x.s.kind === "estimate") - (y.s.kind === "estimate"));
  return cands[0] ?? null;
}
function renderChips() {
  const metric = state.cm && CHIP_METRICS[state.cm] ? state.cm : "gb7_multi";
  const mode = state.cmode || "gen";
  if (tileGroup && tileGroup.metric !== metric) tileGroup = null;
  const zero = state.czero !== "0", log = state.clog === "1", ultra = state.cultra !== "0";
  $("#c-metric").value = metric; $("#c-zero").checked = zero; $("#c-log").checked = log; $("#c-ultra").checked = ultra;
  document.querySelectorAll("#view-chips [data-mode]").forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === mode));
  // Only the dot chart can start above 0: bars must start at 0 to keep their lengths honest, and a log axis has no 0.
  const zeroLocked = mode !== "gen" || log;
  $("#c-zero").disabled = zeroLocked;
  $("#c-zero").closest("label").title = zeroLocked ? (log ? "A log scale has no zero" : "Bars always start at 0 so their lengths stay comparable") : "";

  const unit = CHIP_METRICS[metric].unit ?? "";
  const o = baseOpts();
  const tiers = ["base", "pro", "max", ...(ultra ? ["ultra"] : [])];

  const rows = [];
  for (const c of D.chips) {
    if (c.tier === "ultra" && !ultra) continue;
    for (const b of D.chip_bins.filter(x => x.chip_id === c.chip_id)) {
      const s = chipScore(b.chip_key, metric);
      if (s) rows.push({ chip: c, bin: b, s, value: s.value });
    }
  }

  $("#c-legend").innerHTML = tiers.map(t => `<span class="key"><span class="swatch" style="background:var(${TIER[t].color})"></span>${TIER[t].label}</span>`).join("")
    + `<span class="key"><span class="swatch hollow"></span>Estimate</span>`
    + (chips["a18-pro"] ? `<span class="key"><span class="swatch line"></span>MacBook Neo (A18 Pro)</span>` : "")
    + (Object.values(chips).some(x => x.gpu_neural_accel) ? `<span class="key">${NA_MARK.replace('class="na-mark"', 'class="na-key"')}GPU Neural Accelerators</span>` : "");

  const c = chart("c-chart");
  c.clear();
  if (!rows.length) {
    c.setOption({ title: { text: "No data for this metric yet", left: "center", top: "middle", textStyle: { color: css("--ink-2"), fontSize: 14 } } });
  } else if (mode === "gen") {
    const gens = FAMILIES.filter(f => D.chips.some(x => x.family === f));
    const cats = gens.map(g => g.toUpperCase());
    const pts = {}, band = [], best = [];
    gens.forEach((f, gi) => {
      const vals = [];
      let top = null;
      for (const t of tiers) {
        const chip = D.chips.find(x => x.family === f && x.tier === t);
        const ts = chip && topBinScore(chip.chip_id, metric);
        if (!ts) continue;
        const v = ts.s.value, color = css(TIER[t].color), est = ts.s.kind === "estimate";
        vals.push(v);
        (pts[t] ??= []).push({
          value: [v, cats[gi]], chip, bin: ts.b, s: ts.s,
          itemStyle: est ? { color: css("--surface"), borderColor: color, borderWidth: 2.5 } : { color, borderColor: css("--surface"), borderWidth: 2.5 },
        });
        if (!top || v > top.v) top = { v, chip };
      }
      if (vals.length > 1) band.push([Math.min(...vals), Math.max(...vals), gi]);
      best.push(top);
    });
    const series = [];
    // The band runs from the slowest to the fastest chip of a generation and reaches half its height past both end
    // points, so its round caps wrap the first and last dot.
    const BAND = 22;
    series.push({
      type: "custom", data: band, encode: { x: [0, 1], y: 2 }, silent: true, tooltip: { show: false }, z: 1,
      renderItem: (_, api) => {
        const a = api.coord([api.value(0), api.value(2)]), b = api.coord([api.value(1), api.value(2)]);
        return { type: "rect", shape: { x: a[0] - BAND / 2, y: a[1] - BAND / 2, width: b[0] - a[0] + BAND, height: BAND, r: BAND / 2 }, style: { fill: css("--band") } };
      },
    });
    for (const t of tiers) if (pts[t]) series.push({
      name: TIER[t].label, type: "scatter", data: pts[t], symbolSize: 15, z: 3,
      emphasis: { scale: 1.6, focus: "self", itemStyle: { shadowBlur: 16, shadowColor: css(TIER[t].color) } },
      blur: { itemStyle: { opacity: .3 } },
    });
    const neo = chips["a18-pro"] && topBinScore("a18-pro", metric);
    const firstDots = series.find(x => x.type === "scatter");
    if (neo && firstDots) {
      firstDots.markLine = {
        symbol: "none", silent: true,
        lineStyle: { color: css("--ink-2"), type: [6, 4], width: 1.5 },
        label: { formatter: `Neo ${nf.format(neo.s.value)}`, position: "end", ...(!zero && !log ? { align: "left", padding: [0, 0, 0, 4] } : {}), color: css("--ink-2"), fontFamily: css("--font-mono"), fontSize: 11 },
        data: [{ xAxis: neo.s.value }],
      };
    }
    // Without "Axis from 0" the axis starts a little below the slowest chip, on a round number.
    const allVals = Object.values(pts).flat().map(p => p.value[0]).concat(neo ? [neo.s.value] : []);
    let xMin;
    if (!zero && !log && allVals.length) {
      const lowest = Math.min(...allVals) * 0.9, step = 10 ** Math.floor(Math.log10(lowest)) / 2;
      xMin = Math.floor(lowest / step) * step;
    }
    const ROW = 64, AXIS = 40, TOP = 28;
    $("#c-chart").style.height = gens.length * ROW + AXIS + TOP + "px";
    $("#c-best").hidden = false;
    $("#c-best").style.gridAutoRows = ROW + "px";
    $("#c-best").innerHTML = [...best].reverse().map(b => b ? `<div><b>${nf.format(b.v)}</b><span><i style="background:var(${TIER[b.chip.tier].color})"></i>${esc(b.chip.name)}</span></div>` : "<div></div>").join("");
    $("#c-tiles").hidden = false;
    $("#c-tiles").style.gridTemplateColumns = `repeat(${tiers.length}, auto)`;
    $("#c-tiles").style.gridAutoRows = ROW + "px";
    $("#c-tiles").innerHTML = [...gens].reverse().map(f => tiers.map(t => {
      const chip = D.chips.find(x => x.family === f && x.tier === t);
      if (!chip) return `<span class="chip-tile none tier-${t}" title="No ${f.toUpperCase()} ${TIER[t].label.replace(" (desktop)", "")}"><b>—</b><small>${t}</small></span>`;
      return chipTile(chip, `tier-${t}${topBinScore(chip.chip_id, metric) ? "" : " nodata"}`);
    }).join("")).join("");
    // Size the chart only after the tile and best-score columns beside it have taken their width.
    c.resize();
    c.setOption({
      ...o, grid: { left: 8, right: log ? 20 : 4, top: TOP, bottom: AXIS },
      tooltip: {
        ...o.tooltip, trigger: "item",
        formatter: p => {
          const d = p.data; if (!d?.chip) return "";
          const prevFam = FAMILIES[FAMILIES.indexOf(d.chip.family) - 1];
          const prevChip = prevFam && D.chips.find(x => x.family === prevFam && x.tier === d.chip.tier);
          const prev = prevChip && topBinScore(prevChip.chip_id, metric);
          const gain = prev ? ` <span class="muted">(${gainTxt(d.s.value / prev.s.value)} vs ${esc(prevChip.name)})</span>` : "";
          return `<strong>${esc(d.chip.name)}</strong> <span class="muted">${d.bin.cpu_cores}-core CPU · ${d.bin.gpu_cores}-core GPU</span><br>${nf.format(d.value[0])}${unit ? " " + unit : ""}${gain}`
            + `<br><span class="muted small">${d.s.kind === "estimate" ? "Estimate · " : ""}${d.s.sources.map(id => esc(sourcesById[id]?.publisher ?? id)).join(", ")}</span>`;
        },
      },
      xAxis: { type: log ? "log" : "value", min: xMin, max: tightMax(log), ...o.axisCommon, splitLine: { ...o.axisCommon.splitLine, showMaxLine: log, showMinLine: xMin == null }, axisLine: { show: false }, axisLabel: { ...o.axisCommon.axisLabel, showMaxLabel: log, showMinLabel: xMin == null, formatter: v => v >= 1000 ? `${nf.format(v / 1000)}k` : nf.format(v) } },
      yAxis: { type: "category", data: cats, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { show: false }, splitLine: { show: false } },
      series,
    });
    // An axis start that falls between ticks gets no label or line; one on the tick grid keeps both.
    if (xMin != null) {
      const iv = c.getModel().getComponent("xAxis", 0).axis.scale.getInterval(), k = xMin / iv;
      if (Math.abs(k - Math.round(k)) < 1e-6) c.setOption({ xAxis: { axisLabel: { showMinLabel: true }, splitLine: { showMinLine: true } } });
    }
    linkTilesToChart(c, series);
  } else {
    rows.sort((a, b) => a.value - b.value);
    c.setOption({
      ...o, grid: { left: 170, right: 70, top: 10, bottom: 30 },
      tooltip: { ...o.tooltip, trigger: "item", formatter: p => { const r = rows[p.dataIndex]; return `<strong>${esc(binLabel(r.bin))}</strong><br>${nf.format(r.value)}${unit ? " " + unit : ""}${r.s.kind === "estimate" ? " <span class='muted'>(estimate)</span>" : ""}`; } },
      xAxis: { type: log ? "log" : "value", scale: !zero && !log, max: tightMax(log), ...o.axisCommon, splitLine: { ...o.axisCommon.splitLine, showMaxLine: log }, splitNumber: innerWidth < 600 ? 3 : 5, axisLabel: { color: css("--ink-2"), hideOverlap: true, showMaxLabel: log, formatter: v => v >= 1000 && innerWidth < 600 ? `${nf.format(v / 1000)}k` : nf.format(v) } },
      yAxis: { type: "category", data: rows.map(r => binLabel(r.bin)), ...o.axisCommon, splitLine: { show: false }, axisLabel: { color: css("--ink"), fontSize: 11 } },
      series: [{
        type: "bar", barMaxWidth: 14, barCategoryGap: "30%",
        data: rows.map(r => {
          const color = css(TIER[r.chip.tier].color);
          return { value: r.value, itemStyle: r.s.kind === "estimate" ? { color: css("--surface"), borderColor: color, borderWidth: 1.5, borderRadius: [0, 4, 4, 0] } : { color, borderRadius: [0, 4, 4, 0] } };
        }),
        label: { show: true, position: "right", color: css("--ink-2"), fontSize: 11, formatter: p => nf.format(p.value) },
      }],
    });
    $("#c-tiles").hidden = true; $("#c-best").hidden = true;
    $("#c-chart").style.height = Math.max(480, rows.length * 22 + 60) + "px";
    c.resize();
  }
  if (!rows.length) { $("#c-tiles").hidden = true; $("#c-best").hidden = true; }

  const [title, bench] = CHIP_METRICS[metric].label.split(" · ");
  $("#c-eyebrow").textContent = `Apple silicon · ${bench ?? "Chip specification"}`;
  $("#c-title").textContent = title;
  $("#c-stats").innerHTML = chipStats(metric, tiers).map(x => `<div><dt>${esc(x.k)}</dt><dd>${x.v}${x.sub ? ` <span>${esc(x.sub)}</span>` : ""}</dd></div>`).join("");

  $("#c-note").innerHTML = esc(`${CHIP_METRICS[metric].label}. ${mode === "gen" ? "Each point is the fastest core configuration of that chip; hover for the gain over the previous generation." : "Every core configuration, sorted."}`)
    + (metric === "spec:neural_tops" ? ` <strong>Not comparable across M3 → M4.</strong> Apple doesn’t say how it counts TOPS; reportedly M1–M3 figures count 16-bit floating-point operations and M4 onwards 8-bit integer ones, which roughly doubles the number for the same work (${srcLink("digitaltrends-m4-vs-m3")}). Compare chips within a generation.` : "");
  $("#c-table").innerHTML = `<table><thead><tr><th>Chip</th><th class="num">CPU cores</th><th class="num">GPU cores</th><th class="num">${esc(CHIP_METRICS[metric].short)}</th><th>Kind</th><th>Sources</th></tr></thead><tbody>`
    + rows.sort((a, b) => b.value - a.value).map(r => `<tr><td><span class="tier-dot" style="background:var(${TIER[r.chip.tier].color})"></span>${esc(r.chip.name)}</td><td class="num">${r.bin.cpu_cores}</td><td class="num">${r.bin.gpu_cores}</td><td class="num">${nf.format(r.value)}</td><td>${r.s.kind}</td><td class="small">${r.s.sources.map(srcLink).join(", ")}</td></tr>`).join("")
    + "</tbody></table>";
}
// Chip tiles and chart points highlight each other: hover or focus previews, click pins until clicked again.
let tilePinned = null, tileGroup = null;
function linkTilesToChart(c, series) {
  const at = {};
  series.forEach((s, si) => s.type === "scatter" && s.data.forEach((d, di) => { at[d.chip.chip_id] = { seriesIndex: si, dataIndex: di }; }));
  const tiles = {};
  for (const el of document.querySelectorAll("#c-tiles .chip-tile")) {
    const id = D.chips.find(x => x.name === el.title.split(" · ")[0])?.chip_id;
    if (!id || !at[id]) continue;
    tiles[id] = el;
    el.dataset.chip = id; el.tabIndex = 0; el.setAttribute("role", "button");
    el.setAttribute("aria-label", `Highlight ${el.title} on the chart`);
  }
  const mark = ids => Object.entries(tiles).forEach(([k, el]) => { el.classList.toggle("active", ids.includes(k)); el.setAttribute("aria-pressed", k === tilePinned); });
  // With no single chip, fall back to the group a takeaway asked for.
  // Fading the rest ("focus: self") only works for one point at a time, so a group turns it off.
  let focus = "self";
  const setFocus = f => { if (f === focus) return; focus = f; c.setOption({ series: series.map(s => s.type === "scatter" ? { emphasis: { focus: f } } : {}) }); };
  const show = id => {
    c.dispatchAction({ type: "downplay" });
    const ids = id ? [id] : (tileGroup?.ids ?? []);
    const shown = ids.filter(x => at[x]);
    if (!shown.length) { c.dispatchAction({ type: "hideTip" }); mark([]); return; }
    setFocus(shown.length > 1 ? "none" : "self");
    shown.forEach(x => c.dispatchAction({ type: "highlight", ...at[x] }));
    if (id) c.dispatchAction({ type: "showTip", ...at[id] }); else c.dispatchAction({ type: "hideTip" });
    mark(shown);
  };
  const preview = id => show(id ?? tilePinned);
  const pin = id => { tileGroup = null; tilePinned = tilePinned === id ? null : id; show(tilePinned); };
  if (tilePinned && !at[tilePinned]) tilePinned = null;
  for (const [id, el] of Object.entries(tiles)) {
    el.addEventListener("mouseenter", () => preview(id));
    el.addEventListener("mouseleave", () => preview(null));
    el.addEventListener("focus", () => preview(id));
    el.addEventListener("blur", () => preview(null));
    el.addEventListener("click", () => pin(id));
    el.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pin(id); } });
  }
  c.off("mouseover"); c.off("mouseout"); c.off("click"); c.getZr().off("click");
  c.on("mouseover", { seriesType: "scatter" }, p => mark([p.data.chip.chip_id]));
  c.on("mouseout", { seriesType: "scatter" }, () => preview(null));
  c.on("click", { seriesType: "scatter" }, p => pin(p.data.chip.chip_id));
  // A click on empty chart space unpins.
  c.getZr().on("click", e => { if (!e.target && (tilePinned || tileGroup)) { tilePinned = tileGroup = null; show(null); } });
  if (tilePinned || tileGroup) show(tilePinned);
}
// ---------- chips: key takeaways ----------
// A fixed set of findings across the headline metrics, independent of the chart's filters.
// Each is worked out from measured scores (estimates are skipped), so it stays true as data changes.
const LAPTOP_TIERS = ["base", "pro", "max"];
const TK_ICON = {
  jump: '<path d="M4 16l6-6 4 4 6-7"/><path d="M15 7h5v5"/>',
  flat: '<path d="M5 10h14M5 14h14"/>',
  cross: '<path d="M7 7l10 10M17 7v10H7"/>',
  neo: '<path d="M12 3v18" stroke-dasharray="3 3"/><circle cx="12" cy="12" r="3"/>',
};
function tkScore(chip, metric) {
  const ts = chip && topBinScore(chip.chip_id, metric);
  return ts && ts.s.kind !== "estimate" ? { chip, v: ts.s.value } : null;
}
const tkChip = (f, t) => D.chips.find(x => x.family === f && x.tier === t);
function tkPairs(metric) {
  const out = [];
  for (const t of LAPTOP_TIERS) {
    const row = FAMILIES.map(f => tkScore(tkChip(f, t), metric)).filter(Boolean);
    for (let i = 1; i < row.length; i++) out.push({ a: row[i - 1], b: row[i], r: row[i].v / row[i - 1].v });
  }
  return out;
}
const tkN = x => `<span class="num">${nf.format(x.v)}</span>`;
const tkPct = r => `${r >= 1 ? "+" : "−"}${Math.abs(Math.round((r - 1) * 100))}%`;
function chipTakeaways() {
  const out = [], multi = "gb7_multi", single = "gb7_single";
  const pairs = tkPairs(multi);
  if (pairs.length) {
    const j = pairs.reduce((m, p) => p.r > m.r ? p : m);
    out.push({ kind: "Biggest jump", icon: "jump", metric: multi, chips: [j.a.chip, j.b.chip], sep: "→",
      html: `<strong>${esc(j.b.chip.name)}: ${gainTxt(j.r)} over ${esc(j.a.chip.name)}.</strong> ${tkN(j.b)} vs ${tkN(j.a)} in CPU multi-core, the largest gain between generations of any laptop chip.` });
    const flat = pairs.filter(p => p.r <= 1.03).sort((x, y) => x.r - y.r)[0];
    if (flat) {
      const also = [["gb7_metal", "GPU"], ["llama_tg128", "local AI speed"]].map(([m, label]) => {
        const a = tkScore(flat.a.chip, m), b = tkScore(flat.b.chip, m);
        return a && b && b.v < a.v ? `${label} ${tkPct(b.v / a.v)}` : null;
      }).filter(Boolean);
      const bwA = flat.a.chip.mem_bandwidth_gbs, bwB = flat.b.chip.mem_bandwidth_gbs;
      const bw = bwA && bwB && bwB < bwA ? `, as memory bandwidth fell from ${nf.format(Math.round(bwA))} to ${nf.format(Math.round(bwB))} GB/s` : "";
      out.push({ kind: flat.r >= 0.97 ? "Sidegrade" : "Step back", icon: "flat", metric: multi, chips: [flat.a.chip, flat.b.chip], sep: flat.r >= 0.97 ? "=" : "›",
        html: `<strong>${esc(flat.b.chip.name)} ${flat.r >= 0.97 ? "≈" : "is slower than"} ${esc(flat.a.chip.name)}.</strong> ${tkN(flat.b)} vs ${tkN(flat.a)} in CPU multi-core (${tkPct(flat.r)})`
          + (also.length ? `; ${also.join(" and ")}${bw}` : "") + `. A used ${esc(flat.a.chip.name)} is ${also.length ? "as fast or faster" : "about as fast"}.` });
    }
  }
  // Newest Pro that beats every older Max; then the newest base chip's best older Pro.
  for (const f of [...FAMILIES].reverse()) {
    const pro = tkScore(tkChip(f, "pro"), multi);
    const older = FAMILIES.slice(0, FAMILIES.indexOf(f)).map(g => tkScore(tkChip(g, "max"), multi)).filter(Boolean);
    if (!pro || !older.length || !older.every(m => pro.v >= m.v)) continue;
    const top = older.reduce((a, b) => b.v > a.v ? b : a);
    const base = [...FAMILIES].reverse().map(g => tkScore(tkChip(g, "base"), multi)).find(Boolean);
    const passed = base && FAMILIES.slice(0, FAMILIES.indexOf(base.chip.family)).map(g => tkScore(tkChip(g, "pro"), multi)).filter(p => p && base.v >= p.v).sort((x, y) => y.v - x.v)[0];
    out.push({ kind: "Tier crossover", icon: "cross", metric: multi, chips: [pro.chip, top.chip], sep: "›",
      html: `<strong>${esc(pro.chip.name)} beats every older Max.</strong> ${tkN(pro)} vs ${tkN(top)} for the ${esc(top.chip.name)} in CPU multi-core.`
        + (passed ? ` The base ${esc(base.chip.name)} (${tkN(base)}) also passes the ${esc(passed.chip.name)}.` : "") });
    break;
  }
  // Within each generation, how far apart the laptop tiers are on single-core.
  const spreads = FAMILIES.map(f => LAPTOP_TIERS.map(t => tkScore(tkChip(f, t), single)).filter(Boolean)).filter(r => r.length > 1)
    .map(r => ({ r, s: Math.max(...r.map(x => x.v)) / Math.min(...r.map(x => x.v)) - 1 }));
  if (spreads.length && spreads.every(x => x.s <= 0.10)) {
    const lo = Math.round(Math.min(...spreads.map(x => x.s)) * 100), hi = Math.round(Math.max(...spreads.map(x => x.s)) * 100);
    const full = [...spreads].reverse().find(x => x.r.length === LAPTOP_TIERS.length) ?? spreads.at(-1);
    out.push({ kind: "Tier barely matters", icon: "flat", metric: single, chips: full.r.map(x => x.chip), sep: "",
      html: `<strong>Base, Pro and Max are within ${lo === hi ? hi : `${lo}–${hi}`}% of each other</strong> on single-core in every generation. For single-core speed, a newer generation beats a higher tier.` });
  }
  const allSingle = D.chips.map(c => tkScore(c, single)).filter(Boolean).sort((a, b) => b.v - a.v);
  if (allSingle.length > 1) {
    const [top] = allSingle, next = allSingle.find(x => x.chip.family !== top.chip.family);
    const ultra = D.chips.some(c => c.tier === "ultra");
    out.push({ kind: top.chip.tier === "base" ? "Tier crossover" : "Fastest single-core", icon: "cross", metric: single, chips: [top.chip, next.chip], sep: "›",
      html: `<strong>${top.chip.tier === "base" ? `The base ${esc(top.chip.name)} has` : `${esc(top.chip.name)} has`} the fastest single-core here.</strong> ${tkN(top)}, ahead of the ${esc(next.chip.name)} (${tkN(next)})${ultra ? " and every desktop Ultra" : ""}.` });
  }
  // Where the Neo's A18 Pro sits against the base M chips.
  const neoChip = D.chips.find(c => c.tier === "a");
  const ns = tkScore(neoChip, single), nm = tkScore(neoChip, multi);
  const bases = FAMILIES.map(f => tkChip(f, "base")).filter(Boolean);
  if (ns && nm && bases.length) {
    const near = (m, v) => bases.map(c => tkScore(c, m)).filter(Boolean).reduce((a, b) => Math.abs(b.v - v) < Math.abs(a.v - v) ? b : a);
    const s1 = near(single, ns.v);
    const bm = bases.map(c => tkScore(c, multi)).filter(Boolean);
    const lowest = bm.reduce((a, b) => b.v < a.v ? b : a);
    const m1 = nm.v < lowest.v ? lowest : near(multi, nm.v);
    const below = nm.v < lowest.v;
    out.push({ kind: "MacBook Neo", icon: "neo", metric: multi, chips: [neoChip, s1.chip, m1.chip].filter((c, i, a) => a.indexOf(c) === i), sep: "",
      focus: [s1.chip.chip_id, m1.chip.chip_id], tag: "CPU single & multi-core",
      html: `<strong>Neo's single-core matches an ${esc(s1.chip.name)}</strong> (${tkN(ns)} vs ${tkN(s1)}), but its multi-core is ${below ? `below an ${esc(m1.chip.name)}` : `close to an ${esc(m1.chip.name)}`} (${tkN(nm)} vs ${tkN(m1)}).` });
  }
  return out;
}
function renderTakeaways() {
  const items = chipTakeaways();
  const el = $("#c-takeaways");
  el.hidden = !items.length;
  if (!items.length) return;
  el.innerHTML = `<div class="tk-head"><div><p class="eyebrow">Key takeaways</p><h3 id="tk-title">What the benchmarks say</h3></div><span class="small muted">Worked out from measured Geekbench 7 and llama.cpp scores; estimates are left out.</span></div>`
    + `<ol class="tk-list">${items.map(t => {
      const ids = t.focus ?? t.chips.map(c => c.chip_id);
      const names = t.chips.map(c => c.name).join(" and ");
      return `<li class="tk"><div class="tk-top"><span class="tk-ico" aria-hidden="true"><svg viewBox="0 0 24 24">${TK_ICON[t.icon]}</svg></span><span class="tk-kind">${esc(t.kind)} · ${esc(t.tag ?? CHIP_METRICS[t.metric]?.label.split(" · ")[0] ?? t.metric)}</span></div>`
        + `<p>${t.html}</p>`
        + `<div class="tk-foot"><span class="tk-chips" aria-hidden="true">${t.chips.map(c => chipTile(c)).join(t.sep ? `<span>${t.sep}</span>` : "")}</span>`
        + `<button class="tk-show" type="button" data-metric="${t.metric}" data-chips="${ids.join(",")}" aria-label="Show ${esc(names)} on the ${esc(CHIP_METRICS[t.metric]?.label ?? t.metric)} chart">Show on chart</button></div></li>`;
    }).join("")}</ol>`;
}
function showTakeaway(btn) {
  tilePinned = null;
  tileGroup = { metric: btn.dataset.metric, ids: btn.dataset.chips.split(",") };
  setState({ cm: btn.dataset.metric, cmode: "gen" });
  const card = $("#c-chart").closest(".card");
  const y = card.getBoundingClientRect().top + scrollY - $("header.top").offsetHeight - 12;
  window.scrollTo({ top: y, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
// Headline numbers for the chart header: fastest chip, newest base chip vs the one before it and vs the first.
function chipStats(metric, tiers) {
  const all = D.chips.filter(c => tiers.includes(c.tier)).map(c => ({ c, t: topBinScore(c.chip_id, metric) })).filter(x => x.t);
  if (!all.length) return [];
  const fastest = all.reduce((a, b) => b.t.s.value > a.t.s.value ? b : a);
  const base = FAMILIES.map(f => all.find(x => x.c.family === f && x.c.tier === "base")).filter(Boolean);
  const out = [{ k: "Fastest", v: nf.format(fastest.t.s.value), sub: fastest.c.name }];
  if (base.length >= 2) { const [p, l] = base.slice(-2); out.push({ k: `${l.c.name} vs ${p.c.name}`, v: gainTxt(l.t.s.value / p.t.s.value) }); }
  if (base.length >= 3) { const f = base[0], l = base.at(-1); out.push({ k: `${l.c.name} vs ${f.c.name}`, v: gainTxt(l.t.s.value / f.t.s.value) }); }
  return out;
}
function srcLink(id) {
  const s = sourcesById[id];
  return s ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.publisher)}</a>` : esc(id);
}

// ---------- view: models table ----------
const MODEL_COLS = [
  { k: "label", h: "Model · chip", get: v => v.label, html: v => `<span class="m-model"><span class="tier-dot" style="background:var(${TIER[v.tier].color})"></span>${esc(modelShort(v.model))}</span><span class="m-chip">${esc(binLabel(v.bin))}${v.current ? ' <span class="tag">sold new</span>' : ""}</span>` },
  { k: "year", h: "Year", num: true, get: v => v.year, html: v => String(v.year) },
  { k: "cpu1", h: "CPU 1-core", num: true, get: v => v.m.gb7_single?.value, html: v => metricCell(v.m.gb7_single) },
  { k: "cpuN", h: "CPU multi", num: true, get: v => v.m.gb7_multi?.value, html: v => metricCell(v.m.gb7_multi) },
  { k: "gpu", h: "GPU Metal", num: true, get: v => v.m.gb7_metal?.value, html: v => metricCell(v.m.gb7_metal) },
  { k: "bw", h: "Mem GB/s", num: true, get: v => binBw(v.bin?.chip_key, v.base_ram_gb) },
  { k: "ram", h: "RAM (base → max)", num: true, get: v => v.maxRam, html: v => `${v.base_ram_gb} → ${v.maxRam} GB` },
  { k: "ssd", h: "SSD base", num: true, get: v => v.base_ssd_gb, html: v => ssdLabel(v.base_ssd_gb) },
  { k: "bat", h: "Battery h (Apple)", num: true, get: v => v.batteryH, html: v => v.m.battery_web_h ? `<span title="Measured: ${nf.format(v.m.battery_web_h.value)} h web browsing">${fmt(v.batteryH)}</span>` : fmt(v.batteryH) },
  { k: "kg", h: "Weight kg", num: true, get: v => v.weight_kg },
  { k: "disp", h: "Ext. displays", num: true, get: v => v.max_ext_displays },
  { k: "fan", h: "Fan", get: v => v.model.has_fan == null ? null : (v.model.has_fan ? 1 : 0), html: v => v.model.has_fan == null ? fmt(null) : (v.model.has_fan ? "Yes" : "No") },
  { k: "new", h: "New $", num: true, get: v => v.price.msrp, html: v => v.price.msrp ? usd.format(v.price.msrp) + cfgHtml(v, "msrp") : fmt(null) },
  { k: "launch", h: "Launch $", num: true, get: v => v.price.launch, html: v => v.price.launch ? usd.format(v.price.launch) : fmt(null) },
  { k: "refurb", h: "Refurb $", num: true, get: v => v.price.refurb, html: v => v.price.refurb ? usd.format(v.price.refurb) + cfgHtml(v, "refurb") : fmt(null) },
  { k: "used", h: "Used $", num: true, get: v => v.price.used, html: v => v.price.usedBand ? `${usd.format(v.price.usedBand[0])}–${usd.format(v.price.usedBand[1])}${cfgHtml(v, "used")}` : fmt(null) },
];
// Tooltip for an estimated value: which core configuration it was borrowed from.
function estTitle(s) {
  return s.via && bins[s.via] ? `Estimate, from the ${binLabel(bins[s.via])} configuration` : "Estimate";
}
function metricCell(s) {
  if (!s) return fmt(null);
  const t = `title="${esc(estTitle(s))}"`;
  return s.kind === "estimate" ? `<span class="est" ${t}>${nf.format(s.value)}</span>` : nf.format(s.value);
}
const selected = new Set();
const normQ = t => t.toLowerCase().replace(/["“”″]|''/g, "″").replace(/[\s-]*inch\b/g, "″").replace(/[\s-]+/g, " ").trim();
function renderModels() {
  const q = normQ(state.mq ?? ""), line = state.mline ?? "", tier = state.mtier ?? "", yearMin = +(state.myear ?? 0), cur = state.mcur === "1";
  $("#m-q").value = state.mq ?? ""; $("#m-line").value = line; $("#m-tier").value = tier; $("#m-year").value = String(yearMin || ""); $("#m-current").checked = cur;
  const sortK = state.msort ?? "year", dir = state.mdir === "asc" ? 1 : -1;
  const col = MODEL_COLS.find(c => c.k === sortK) ?? MODEL_COLS[1];
  const rows = variants.filter(v =>
    (!q || normQ(v.label).includes(q) || normQ(v.model.name).includes(q)) &&
    (!line || v.model.line === line) && (!tier || v.tier === tier) && v.year >= yearMin && (!cur || v.current))
    .sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (x > y ? 1 : x < y ? -1 : 0) * dir;
    });
  $("#m-count").textContent = `${rows.length} of ${variants.length} configurations`;
  $("#m-table").innerHTML = `<table><thead><tr><th><span class="sr-only">Select</span></th>${MODEL_COLS.map(c => `<th class="sortable ${c.num ? "num" : ""} ${c.k === sortK ? "sorted" : ""}" data-k="${c.k}" ${c.k === sortK ? `aria-sort="${dir > 0 ? "ascending" : "descending"}"` : ""}>${c.h}</th>`).join("")}</tr></thead><tbody>`
    + (rows.length ? "" : `<tr><td class="empty-row" colspan="${MODEL_COLS.length + 1}">No configuration matches these filters. <button class="btn" type="button" id="m-clear">Clear filters</button></td></tr>`)
    + rows.map(v => `<tr><td><input type="checkbox" data-id="${esc(v.id)}" ${selected.has(v.id) ? "checked" : ""} aria-label="Select ${esc(v.label)}"></td>${MODEL_COLS.map(c => `<td class="${c.num ? "num" : ""} ${c.k === sortK ? "sorted" : ""}">${c.html ? c.html(v) : fmt(c.get(v))}</td>`).join("")}</tr>`).join("")
    + "</tbody></table>";
  updateCompareBtn();
}
function updateCompareBtn() {
  const b = $("#m-compare");
  b.textContent = `Compare selected (${selected.size} of 4)`;
  b.disabled = selected.size < 2;
}

// ---------- view: compare ----------
const CMP_ROWS = [
  ["Price (USD)"],
  ["Apple price today", v => v.price.msrp, { best: "min", money: true, sub: v => cfgHtml(v, "msrp") }],
  ["Launch price", v => v.price.launch, { best: "min", money: true }],
  ["Apple Refurbished from", v => v.price.refurb, { best: "min", money: true, sub: v => cfgHtml(v, "refurb") }],
  ["Used (typical)", v => v.price.used, { best: "min", money: true, sub: v => cfgHtml(v, "used") }],
  ["Performance"],
  ["CPU single-core (Geekbench 7)", v => v.m.gb7_single?.value, { best: "max", est: v => v.m.gb7_single?.kind === "estimate" && v.m.gb7_single }],
  ["CPU multi-core (Geekbench 7)", v => v.m.gb7_multi?.value, { best: "max", est: v => v.m.gb7_multi?.kind === "estimate" && v.m.gb7_multi }],
  ["GPU (Geekbench 7 Metal)", v => v.m.gb7_metal?.value, { best: "max", est: v => v.m.gb7_metal?.kind === "estimate" && v.m.gb7_metal }],
  ["Blender 5.3 GPU (samples/min)", v => v.m.blender_median?.value, { best: "max", est: v => v.m.blender_median?.kind === "estimate" && v.m.blender_median }],
  ["LLM generation (tok/s)", v => v.m.llama_tg128?.value, { best: "max", est: v => v.m.llama_tg128?.kind === "estimate" && v.m.llama_tg128 }],
  ["Memory bandwidth (GB/s)", v => binBw(v.bin?.chip_key, v.base_ram_gb), { best: "max" }],
  ["GPU Neural Accelerators", v => v.chip?.gpu_neural_accel == null ? null : v.chip.gpu_neural_accel ? "Yes" : "No"],
  ["CPU / GPU cores", v => `${v.bin.cpu_cores} / ${v.bin.gpu_cores}`],
  ["Sustained (10-min loop, %)", v => v.m.sustained_pct?.value, { best: "max" }],
  ["Battery & thermals"],
  ["Battery, web (measured h)", v => v.m.battery_web_h?.value, { best: "max" }],
  ["Battery, Apple rating (h)", v => v.rated_web_h, { best: "max" }],
  ["Battery capacity (Wh)", v => v.battery_wh, { best: "max" }],
  ["Fan", v => v.model.has_fan == null ? null : v.model.has_fan ? "Yes" : "No (silent)"],
  ["Noise at full load (dB)", v => v.m.noise_load_db?.value, { best: "min" }],
  ["Display"],
  ["Size", v => v.model.size_in ? `${v.model.size_in}″` : null],
  ["Panel", v => [({ ips: "IPS LCD", "mini-led": "Mini-LED", oled: "OLED" })[v.model.display_type], v.model.promotion ? "ProMotion 120 Hz" : null].filter(Boolean).join(", ") || null],
  ["Resolution", v => v.model.display_res],
  ["Brightness SDR / HDR (nits)", v => v.model.sdr_nits ? `${v.model.sdr_nits}${v.model.hdr_nits ? " / " + v.model.hdr_nits : ""}` : null],
  ["Memory & storage"],
  ["RAM options (GB)", v => v.ramOpts.join(", ")],
  ["Base SSD", v => ssdLabel(v.base_ssd_gb)],
  ["Ports & connectivity"],
  ["Thunderbolt / USB-C", v => v.tb_ports ? `${v.tb_ports} × ${({ "usb-c-10g": "USB-C 10Gb/s", tb3: "TB3/USB4", tb4: "TB4", tb5: "TB5" })[v.tb_version] ?? ""}` : null],
  ["External displays", v => v.max_ext_displays, { best: "max" }],
  ["HDMI / SD / MagSafe", v => [v.model.hdmi && v.model.hdmi !== "none" ? `HDMI ${v.model.hdmi}` : null, v.model.sd_slot ? "SD" : null, v.model.magsafe ? "MagSafe" : null].filter(Boolean).join(" · ") || "—"],
  ["Wi-Fi / Bluetooth", v => v.model.wifi ? `Wi-Fi ${v.model.wifi} / BT ${v.model.bluetooth ?? "—"}` : null],
  ["Webcam", v => v.model.webcam],
  ["Physical"],
  ["Weight (kg)", v => v.weight_kg, { best: "min" }],
  ["Thickness (cm)", v => v.model.thickness_cm, { best: "min" }],
  ["Colours", v => v.model.colors?.replaceAll(";", ", ")],
  ["Longevity"],
  ["Announced", v => v.model.announced],
  ["macOS updates", v => v.supported == null ? "Unknown" : v.supported ? "Current" : `Ended (${v.model.last_macos})`],
  ["Apple Intelligence", v => v.model.apple_intelligence == null ? null : v.model.apple_intelligence ? "Yes" : "No"],
];
function renderCompare() {
  const ids = [...new Set((state.ids ?? "").split(",").filter(id => variantById[id]))].slice(0, 4);
  while (ids.length < 2 && variants.length > ids.length) {
    const pick = [...variants].reverse().find(v => !ids.includes(v.id) && v.current) ?? variants.find(v => !ids.includes(v.id));
    ids.push(pick.id);
  }
  state.ids = ids.join(","); writeHash();
  const opts = sel => variants.map(v => `<option value="${esc(v.id)}" ${v.id === sel ? "selected" : ids.includes(v.id) ? "disabled" : ""}>${esc(v.label)}</option>`).join("");
  $("#cmp-pickers").innerHTML = ids.map((id, i) => `<div class="picker"><span class="swatch" style="background:var(${SLOTS[i]})"></span><select data-i="${i}" aria-label="Model ${i + 1}">${opts(id)}</select>${ids.length > 2 ? `<button class="btn" type="button" data-rm="${i}" aria-label="Remove model ${i + 1}">×</button>` : ""}</div>`).join("")
    + (ids.length < 4 ? `<div class="picker"><button class="btn" id="cmp-add" type="button">+ Add a model</button></div>` : "");
  const vs = ids.map(id => variantById[id]);

  let html = `<table class="compare" style="min-width:${170 + vs.length * 150}px"><colgroup><col class="label">${vs.map(() => "<col>").join("")}</colgroup><thead><tr><th></th>${vs.map((v, i) => `<th class="cmp-head">${photo(v.model, "md")}<div class="cmp-name">${chipTile(v.chip, "sm")}<span><span class="swatch" style="background:var(${SLOTS[i]})"></span> ${esc(v.model.name)}<br><span class="muted">${v.bin.cpu_cores}-core CPU · ${v.bin.gpu_cores}-core GPU</span></span></div></th>`).join("")}</tr></thead><tbody>`;
  for (const [label, get, opt = {}] of CMP_ROWS) {
    if (!get) { html += `<tr class="group"><th colspan="${vs.length + 1}">${label}</th></tr>`; continue; }
    const vals = vs.map(get);
    const nums = vals.filter(x => typeof x === "number");
    const best = opt.best && nums.length > 1 && new Set(nums).size > 1 ? (opt.best === "max" ? Math.max(...nums) : Math.min(...nums)) : null;
    const max = nums.length ? Math.max(...nums) : 0;
    html += `<tr><th scope="row">${label}</th>` + vals.map((x, i) => {
      if (x == null || x === "") return `<td class="na">—</td>`;
      if (typeof x !== "number") return `<td>${esc(x)}</td>`;
      const txt = opt.money ? usd.format(x) : nf.format(x);
      const est = opt.est?.(vs[i]);
      const bar = opt.best && max > 0 ? `<div class="minibar" style="width:${(x / max) * 100}%;background:var(${SLOTS[i]})"></div>` : "";
      return `<td class="num"><span class="${x === best ? "best" : ""} ${est ? "est" : ""}"${est ? ` title="${esc(estTitle(est))}"` : ""}>${txt}</span>${opt.sub?.(vs[i]) ?? ""}${bar}</td>`;
    }).join("") + "</tr>";
  }
  html += `<tr class="group"><th colspan="${vs.length + 1}">Watch out for</th></tr><tr><th scope="row"></th>${vs.map(v => `<td>${gotchasFor(v).map(g => gotchaHtml(g, true)).join("") || '<span class="na">Nothing notable</span>'}</td>`).join("")}</tr>`;
  $("#cmp-table").innerHTML = html + "</tbody></table>";
}

// ---------- view: find my Mac ----------
// Each factor runs from the weakest MacBook (0) to the best (1), so fit scores use the whole range.
const factorRanges = {};
function factorRange(key) {
  if (!(key in factorRanges)) {
    const vals = (FACTORS[key].range?.() ?? variants.map(v => FACTORS[key].get(v))).filter(x => x != null && x > 0);
    factorRanges[key] = vals.length ? { min: Math.min(...vals), max: Math.max(...vals) } : null;
  }
  return factorRanges[key];
}
function scoreVariant(v, weights, price) {
  let sum = 0, wsum = 0, wtotal = 0;
  const parts = {};
  for (const [k, w] of Object.entries(weights)) {
    if (!w) continue;
    wtotal += w;
    const x = FACTORS[k].get(v, price), rg = factorRange(k);
    if (x == null || rg == null) continue;
    const span = rg.max - rg.min;
    const n = span ? Math.min(1, Math.max(0, (FACTORS[k].lower ? rg.max - x : x - rg.min) / span)) : 1;
    parts[k] = n; sum += n * w; wsum += w;
  }
  return { score: wsum ? sum / wsum : 0, coverage: wtotal ? wsum / wtotal : 0, parts };
}
function priceFor(v, market) {
  const opts = market === "any" ? ["msrp", "refurb", "used"] : [market];
  let best = null;
  for (const mk of opts) {
    const p = v.price[mk];
    if (p != null && (best == null || p < best.p)) best = { p, mk };
  }
  return best;
}
const MARKET_LABEL = { msrp: "new", refurb: "Apple refurbished", used: "used, typical" };
function currentWeights() {
  const use = USES[state.use] ? state.use : "everyday";
  const w = { ...USES[use].w };
  for (const k of Object.keys(FACTORS)) if (state["w_" + k] != null) w[k] = +state["w_" + k];
  return w;
}
function renderFindWeights() {
  const w = currentWeights();
  $("#f-weights").innerHTML = Object.entries(FACTORS).map(([k, f]) => `<label>${f.label}<output>${w[k] ?? 0}</output><input type="range" min="0" max="60" step="5" value="${w[k] ?? 0}" data-w="${k}"></label>`).join("")
    + `<p class="small"><button class="btn" type="button" id="f-reset">Reset to preset</button></p>`;
}
function renderFind() {
  const budget = +(state.budget ?? 1200), market = state.market ?? "any", use = USES[state.use] ? state.use : "everyday";
  const size = state.size ?? "any", minRam = +(state.ram ?? 0), sortBy = state.fsort ?? "fit";
  const needDisplays = state.disp === "1", needFan = state.fan === "1", needSupported = state.sup !== "0";
  if (document.activeElement !== $("#f-budget")) $("#f-budget").value = budget;
  $("#f-market").value = market; $("#f-use").value = use; $("#f-size").value = size; $("#f-ram").value = String(minRam);
  $("#f-displays").checked = needDisplays; $("#f-fan").checked = needFan; $("#f-supported").checked = needSupported;
  // Only Macs known to have lost updates are dropped; with no support data at all the filter would do nothing, so it is disabled.
  const noMacosData = variants.every(v => v.supported == null);
  $("#f-supported").disabled = noMacosData;
  $("#f-supported").closest("label").title = noMacosData ? "macOS support end dates are not collected yet" : "";
  document.querySelectorAll("#view-find [data-sort]").forEach(b => b.setAttribute("aria-pressed", b.dataset.sort === sortBy));
  if (!$("#f-weights").childElementCount) renderFindWeights();
  const extra = [market !== "any", size !== "any", minRam > 0, needDisplays, needFan, !needSupported, Object.keys(FACTORS).some(k => state["w_" + k] != null)].filter(Boolean).length;
  $("#f-more-count").textContent = extra ? `${extra} set` : "";
  const weights = currentWeights();

  const sizeOk = v => size === "any" || (size === "small" && v.model.size_in < 14.9) || (size === "mid" && v.model.size_in >= 14.9 && v.model.size_in < 16) || (size === "large" && v.model.size_in >= 16);
  const meetsNeeds = v => sizeOk(v) && v.maxRam >= minRam
    && (!needDisplays || (v.max_ext_displays ?? 0) >= 2) && (!needFan || v.model.has_fan) && (!needSupported || v.supported !== false);
  const priced = variants.map(v => ({ v, price: priceFor(v, market) })).filter(({ v, price }) => price && meetsNeeds(v));
  const cands = priced.filter(({ price }) => price.p <= budget)
    .map(c => ({ ...c, ...scoreVariant(c.v, weights, c.price) }));
  cands.forEach(c => c.value = c.score / c.price.p * 1000);
  cands.sort((a, b) => sortBy === "value" ? b.value - a.value : b.score - a.score || a.price.p - b.price.p);

  const top = cands.slice(0, 10);
  // Strengths are judged against what this budget can buy, not against the best MacBook overall.
  const poolMax = {};
  cands.forEach(c => Object.entries(c.parts).forEach(([k, n]) => poolMax[k] = Math.max(poolMax[k] ?? 0, n)));
  const rel = (k, n) => poolMax[k] ? n / poolMax[k] : 0;
  const where = { any: "", msrp: " new", refurb: " refurbished", used: " used" }[market] ?? "";
  $("#f-count").innerHTML = cands.length
    ? `<strong>${cands.length} MacBook${cands.length === 1 ? "" : "s"}</strong> fit ${usd.format(budget)}${where}${cands.length > top.length ? ` <span class="muted">· top ${top.length} shown</span>` : ""}`
    : "";
  $("#f-results").innerHTML = top.length ? top.map((c, i) => {
    const v = c.v;
    const fit = Math.round(c.score * 100);
    const strengths = Object.entries(c.parts).filter(([k, n]) => weights[k] > 0 && rel(k, n) >= 0.9).sort((a, b) => weights[b[0]] - weights[a[0]]).slice(0, 3).map(([k]) => lcFirst(FACTORS[k].label));
    const weak = Object.entries(c.parts).filter(([k, n]) => rel(k, n) < 0.6 && weights[k] >= 15).map(([k]) => lcFirst(FACTORS[k].label));
    const ram = priceRam(v, c.price.mk);
    const ramNote = minRam > ram ? ` This price is for ${ram} GB; the ${minRam} GB version costs more.` : "";
    const g = gotchasFor(v).filter(x => x.severity !== "info" && !(c.price.mk === "used" && NEW_PRICE_ONLY.has(x.gotcha_id))).slice(0, 3);
    const sub = [`${v.bin.cpu_cores}-core CPU · ${v.bin.gpu_cores}-core GPU`, `${ram} GB · ${ssdLabel(priceSsd(v, c.price.mk))}`, v.model.has_fan === false ? "fanless" : null].filter(Boolean).join(" · ");
    return `<article class="card result"><div class="rank" aria-label="Rank ${i + 1}">${i + 1}</div>${photo(v.model, "md")}<div class="body">
        <h3>${esc(v.model.name)}</h3>
        <div class="sub">${chipTile(v.chip, "sm")}<span>${esc(sub)}</span></div>
        <div class="fit"><span class="label">Fit ${fit}</span><div class="scorebar" aria-hidden="true"><div style="width:${Math.min(100, fit)}%"></div></div></div>
        <p class="why">${strengths.length ? `Among Macs in budget, strong on ${strengths.join(", ")}.` : "No standout strength at this budget."}${weak.length ? ` Weaker on ${weak.join(", ")}.` : ""}${ramNote}${c.coverage < 0.7 ? ` <span class="muted">Only ${Math.round(c.coverage * 100)}% of the weighting has data for this model.</span>` : ""}</p>
        ${g.length ? `<div class="gotchas">${g.map(x => gotchaHtml(x, true)).join("")}</div>` : ""}
        <div class="actions"><a href="#view=compare&ids=${encodeURIComponent(v.id)}">Compare in detail</a></div>
      </div><div class="price">${usd.format(c.price.p)}<div class="small muted">${MARKET_LABEL[c.price.mk]}</div>${cfgHtml(v, c.price.mk)}</div></article>`;
  }).join("") : emptyFind(priced, budget, where);
}
// Warnings about Apple's own prices say nothing about a used price.
const NEW_PRICE_ONLY = new Set(["m5-prices-rose-june-2026"]);
function emptyFind(priced, budget, where) {
  const cheapest = [...priced].sort((a, b) => a.price.p - b.price.p)[0];
  if (!cheapest) return `<div class="card empty"><p><strong>No MacBook meets these must-haves${where} at any price.</strong></p><p>Try “New, refurbished or used”, or fewer must-haves.</p></div>`;
  const p = cheapest.price.p, to = Math.ceil(p / 50) * 50;
  return `<div class="card empty"><p><strong>Nothing fits ${usd.format(budget)}${where}.</strong></p><p>The cheapest match is the ${esc(cheapest.v.label)} at ${usd.format(p)} (${MARKET_LABEL[cheapest.price.mk]}).</p>`
    + `<p><button class="btn" type="button" data-setbudget="${to}">Set budget to ${usd.format(to)}</button></p></div>`;
}

// ---------- view: upgrade ----------
const UPG_METRICS = {
  gb7_single: "CPU single-core", gb7_multi: "CPU multi-core", gb7_metal: "GPU (Metal)", blender_median: "GPU 3D (Blender)",
  llama_tg128: "Local AI tok/s", battery: "Battery life (Apple rating)", bandwidth: "Memory bandwidth",
};
const upgEst = (v, k) => !["battery", "bandwidth"].includes(k) && v.m[k]?.kind === "estimate" ? v.m[k] : null;
// An estimated value, or a gain worked out from one, is shown in italics with its origin.
const upgMark = (html, ...ests) => { const e = ests.find(Boolean); return e ? `<span class="est" title="${esc(estTitle(e))}">${html}</span>` : html; };
function upgValue(v, k) {
  if (k === "battery") return v.batteryH;
  if (k === "bandwidth") return binBw(v.bin?.chip_key, v.base_ram_gb);
  return v.m[k]?.value ?? null;
}
const UPG_UNITS = { llama_tg128: "tok/s", battery: "h", bandwidth: "GB/s" };
const MK_LABEL = { msrp: "new", refurb: "refurb", used: "used" };
function renderUpgrade() {
  const curId = variantById[state.ucur] ? state.ucur : (variants.find(v => v.chip_key.startsWith("m1-pro")) ?? variants[0]).id;
  let k = UPG_METRICS[state.um] ? state.um : "gb7_multi";
  const scope = state.uscope ?? "shipping";
  const sort = ["gain", "value", "price"].includes(state.usort) ? state.usort : "gain";
  state.ucur = curId;
  $("#u-current").value = curId; $("#u-metric").value = k; $("#u-scope").value = scope;
  document.querySelectorAll("[data-usort]").forEach(b => b.setAttribute("aria-pressed", b.dataset.usort === sort));
  const cur0 = variantById[curId];
  // Metrics with no value for your Mac can't be compared, so they are greyed out and skipped.
  for (const o of $("#u-metric").options) {
    const none = upgValue(cur0, o.value) == null;
    o.disabled = none; o.textContent = UPG_METRICS[o.value] + (none ? " (no data for this Mac)" : "");
  }
  if (upgValue(cur0, k) == null) { k = Object.keys(UPG_METRICS).find(m => upgValue(cur0, m) != null) ?? k; $("#u-metric").value = k; }
  const sameGen = state.usame === "1";
  $("#u-samegen").checked = sameGen;
  const cur = cur0, base = upgValue(cur, k), unit = UPG_UNITS[k] ? ` ${UPG_UNITS[k]}` : "";
  const curPrice = priceFor(cur, "any");
  $("#u-you").innerHTML = `${photo(cur.model, "sm")}<div class="upg-you-name"><span class="eyebrow">Your Mac</span>${chipTile(cur.chip, "sm")}<strong>${esc(cur.label)}</strong></div>`
    + `<dl class="stats"><div><dt>${esc(UPG_METRICS[k])}</dt><dd>${base != null ? upgMark(nf.format(base), upgEst(cur, k)) + `<span>${esc(unit)}</span>` : "—"}</dd></div>`
    + `<div><dt>Worth today</dt><dd>${curPrice ? `<span class="price">${usd.format(curPrice.p)}</span> <span>${MK_LABEL[curPrice.mk]}</span>` : "—"}</dd></div></dl>`;

  // Rows with the same chip and the same value are one result: the number is shown once, with every body that has it.
  const groups = new Map();
  for (const v of variants) {
    const newer = v.model.announced > cur.model.announced, sibling = sameGen && v.chip.family === cur.chip.family && v.chip_key !== cur.chip_key;
    if (v.id === curId || !(newer || sibling) || (scope !== "all" && !v.current)) continue;
    const x = upgValue(v, k);
    if (x == null || !base) continue;
    const key = `${v.chip_key}|${x}`;
    if (!groups.has(key)) groups.set(key, { chip: v.chip, bin: v.bin, tier: v.tier, x, r: x / base, est: upgEst(v, k) || upgEst(cur, k), bodies: [] });
    groups.get(key).bodies.push({ v, pr: priceFor(v, "any") });
  }
  const rows = [...groups.values()];
  for (const g of rows) {
    g.bodies.sort((a, b) => (a.pr?.p ?? Infinity) - (b.pr?.p ?? Infinity));
    g.best = g.bodies[0].pr;
    g.perK = g.best && g.r > 1 ? (g.r - 1) * 100 / (g.best.p / 1000) : null;
  }
  const byGain = (a, b) => b.r - a.r;
  rows.sort(sort === "gain" ? byGain
    : sort === "value" ? (a, b) => (b.perK ?? -Infinity) - (a.perK ?? -Infinity) || byGain(a, b)
    : (a, b) => (a.best?.p ?? Infinity) - (b.best?.p ?? Infinity) || byGain(a, b));
  const maxR = Math.max(...rows.map(g => Math.abs(g.r - 1)), 0.01);
  const nBodies = rows.reduce((n, g) => n + g.bodies.length, 0);
  $("#u-count").textContent = rows.length ? `${rows.length} results across ${nBodies} ${sameGen ? "newer or same-generation" : "newer"} MacBooks` : "";
  // Overview: one line per result on a scale centred on your Mac, so a slower Mac's bar points left.
  const neg = Math.max(0, ...rows.map(g => 1 - g.r)), pos = Math.max(0, ...rows.map(g => g.r - 1)), span = neg + pos || 1;
  const zero = neg / span * 100;
  const names = rows.map(g => binLabel(g.bin));
  $("#u-overview").hidden = !base || rows.length < 3;
  $("#u-overview").innerHTML = rows.length < 3 ? "" :
    `<div class="upg-ov-head"><span></span><span class="upg-ov-track"><i class="upg-ov-zero" style="left:${zero}%"></i><span class="upg-ov-you" style="left:${zero}%">Your Mac</span></span></div>`
    + rows.map((g, i) => {
      const up = g.r >= 1, w = Math.abs(g.r - 1) / span * 100, name = names.filter(n => n === names[i]).length > 1 ? `${names[i]} · ${modelShort(g.bodies[0].v.model)}` : names[i];
      return `<button type="button" class="upg-ov-row" data-ujump="${i}" aria-label="${esc(name)}: ${gainTxt(g.r)} ${up ? "faster" : "slower"}${g.best ? `, from ${usd.format(g.best.p)}` : ""}. Show details">`
        + `<span class="upg-ov-name"><i style="background:var(${TIER[g.tier].color})"></i>${esc(name)}</span>`
        + `<span class="upg-ov-track"><i class="upg-ov-zero" style="left:${zero}%"></i><b style="left:${up ? zero : zero - w}%;width:${Math.max(w, 0.6)}%;background:var(${up ? TIER[g.tier].color : "--neg"})"></b></span>`
        + `<span class="upg-ov-gain${up ? "" : " down"}">${upgMark(gainTxt(g.r), g.est)}</span>`
        + `<span class="upg-ov-price">${g.best ? usd.format(g.best.p) : "—"}</span></button>`;
    }).join("");
  const others = ["gb7_single", "gb7_multi", "gb7_metal", "llama_tg128"].filter(x => x !== k);
  $("#u-list").innerHTML = !base ? `<div class="card empty"><p>No ${esc(UPG_METRICS[k])} data for your Mac.</p></div>`
    : !rows.length ? `<div class="card empty"><p>No newer MacBooks with data for this.</p></div>`
    : rows.map((g, i) => {
      const v0 = g.bodies[0].v, up = g.r >= 1;
      const extra = others.map(x => { const a = upgValue(cur, x), b = upgValue(v0, x); return a && b ? `<span>${esc(UPG_METRICS[x])} <b>${upgMark(gainTxt(b / a), upgEst(v0, x), upgEst(cur, x))}</b></span>` : ""; }).filter(Boolean).join("");
      return `<article class="card upg-row" id="upg-${i}" tabindex="-1">
        <div class="upg-head">${chipTile(g.chip, "sm")}<div class="upg-name"><strong>${esc(g.chip.name)}</strong><span class="muted">${g.bin.cpu_cores}-core CPU · ${g.bin.gpu_cores}-core GPU · ${upgMark(nf.format(g.x), upgEst(v0, k))}${esc(unit)}</span></div>
          <div class="upg-val ${up ? "" : "down"}">${up ? "" : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>'}${upgMark(gainTxt(g.r), g.est)}<small>${up ? "faster than yours" : "slower than yours"}</small></div></div>
        <div class="upg-bar" role="img" aria-label="${gainTxt(g.r)} versus your Mac"><span style="width:${Math.max(2, Math.abs(g.r - 1) / maxR * 100)}%;background:var(${up ? TIER[g.tier].color : "--neg"})"></span></div>
        ${extra ? `<p class="upg-extra">${extra}</p>` : ""}
        <ul class="upg-bodies">${g.bodies.map(b => `<li><span>${esc(modelShort(b.v.model))}</span>${b.pr ? `<b>${usd.format(b.pr.p)}</b><small>${MK_LABEL[b.pr.mk]}${priceCfg(b.v, b.pr.mk) ? ` · ${esc(priceCfg(b.v, b.pr.mk))}` : ""}</small>` : '<small>no price</small>'}</li>`).join("")}</ul>
        ${g.perK != null ? `<p class="upg-perk muted small">+${nf.format(g.perK)}% per $1,000 at the cheapest price</p>` : ""}
      </article>`;
    }).join("");
  const ks = Object.keys(UPG_METRICS);
  const all = variants.filter(v => v.id !== curId && (v.model.announced > cur.model.announced || (sameGen && v.chip.family === cur.chip.family && v.chip_key !== cur.chip_key)) && (scope === "all" || v.current));
  $("#u-table").innerHTML = `<table><thead><tr><th>Model</th>${ks.map(x => `<th class="num">${UPG_METRICS[x]}</th>`).join("")}<th class="num">Price</th></tr></thead><tbody>`
    + all.map(v => `<tr><td>${esc(v.label)}</td>${ks.map(x => { const a = upgValue(cur, x), b = upgValue(v, x); return `<td class="num">${a && b ? upgMark(`${b >= a ? "+" : ""}${nf.format((b / a - 1) * 100)}%`, upgEst(v, x), upgEst(cur, x)) : fmt(null)}</td>`; }).join("")}<td class="num">${priceFor(v, "any") ? usd.format(priceFor(v, "any").p) : fmt(null)}</td></tr>`).join("")
    + "</tbody></table>";
}

// ---------- view: local AI ----------
// Decode speed is memory-bound: tok/s ≈ k × bandwidth ÷ GB read per token. k is calibrated per chip bin from the
// llama.cpp "Llama 7B Q4_0" tg128 rows (3.56 GiB of weights); a bin without that row uses the median k.
// MoE models read only their active experts per token, so they need RAM for all weights but bandwidth for the active share.
const LLAMA7B_Q4_GB = 3.56 * 1.073741824;
const AI_QUANTS = {
  best: { label: "Best that fits (GGUF)", format: "gguf", best: true },
  bestmlx: { label: "Best that fits (MLX)", format: "mlx", best: true },
  q4: { label: "4-bit GGUF (Q4_K_M)", format: "gguf", pick: q => q.quant === "Q4_K_M" ? 3 : /^(Q4|IQ4|MXFP4)/i.test(q.quant) ? 2 : /^UD-Q4/i.test(q.quant) ? 1 : 0, bits: 4 },
  q8: { label: "8-bit GGUF (Q8_0)", format: "gguf", pick: q => q.quant === "Q8_0" ? 3 : /^Q8/i.test(q.quant) ? 2 : /^UD-Q8/i.test(q.quant) ? 1 : 0, bits: 8 },
  mlx4: { label: "4-bit MLX", format: "mlx", pick: q => /^4.?bit/i.test(q.quant) ? 3 : /mxfp4/i.test(q.quant) ? 2 : /^oQ4/i.test(q.quant) ? 1 : 0, bits: 4 },
  mlx8: { label: "8-bit MLX", format: "mlx", pick: q => /^8.?bit/i.test(q.quant) ? 3 : 0, bits: 8 },
};
// Below 3 bits quality can drop sharply, depending on the model, so "best that fits" takes 2-bit only when nothing bigger fits.
const MIN_BITS = 3;
function quantBits(name) {
  if (/mxfp4/i.test(name)) return 4;
  const m = name.match(/(\d+(?:\.\d+)?)\s*-?bit/i) ?? name.match(/I?Q(\d)/i);
  return m ? +m[1] : null;
}
// LM Studio names its MLX files "4bit" and its GGUF files "Q4_K_M"; Ollama runs GGUF.
const speedFormat = r => r.runtime === "mlx" || (r.runtime === "lmstudio" && !/Q\d/i.test(r.quant)) ? "mlx" : "gguf";
const AI_CTX = { 8: "8k tokens", 32: "32k tokens" };
const AI_PROMPT = { 2: "2k tokens", 8: "8k tokens", 32: "32k tokens" };
const USABLE_TPS = 10;
let kByBin = null, kMedian = null, ppByBin = null, ppArch = null;
// Reading the prompt is compute-bound: tok/s ≈ chip compute ÷ active parameters. Chip compute is llama.cpp's
// Llama 7B pp512 result × 6.74B parameters; a bin without it borrows a sibling bin of the same chip, scaled by GPU cores.
// The raw estimate runs fast for MoE models and slow for dense ones, so a per-architecture factor is fitted on the
// measured pp_tps rows.
const LLAMA7B_PARAMS_B = 6.74;
const activeParams = llm => llm.arch === "moe" && llm.params_active_b ? llm.params_active_b : llm.params_total_b;
function chipPP(chipKey) {
  const own = chipScore(chipKey, "llama_pp512");
  if (own) return own.value;
  const b = D.chip_bins.find(x => x.chip_key === chipKey);
  const sib = b && D.chip_bins.filter(x => x.chip_id === b.chip_id && x.chip_key !== chipKey && chipScore(x.chip_key, "llama_pp512"))
    .sort((x, y) => Math.abs(x.gpu_cores - b.gpu_cores) - Math.abs(y.gpu_cores - b.gpu_cores))[0];
  return sib ? chipScore(sib.chip_key, "llama_pp512").value * b.gpu_cores / sib.gpu_cores : null;
}
function rawPP(chipKey, llm) {
  const c = ppByBin[chipKey];
  return c && activeParams(llm) ? c * LLAMA7B_PARAMS_B / activeParams(llm) : null;
}
function predictPP(chipKey, llm) {
  const r = rawPP(chipKey, llm);
  return r ? r / (ppArch[llm.arch] ?? 1) : null;
}
function calibratePP() {
  ppByBin = {};
  for (const b of D.chip_bins) { const c = chipPP(b.chip_key); if (c) ppByBin[b.chip_key] = c; }
  const ratios = {};
  for (const r of D.llm_speed ?? []) {
    const llm = (D.llm_models ?? []).find(m => m.llm_id === r.llm_id);
    const p = llm && r.pp_tps ? rawPP(r.chip_key, llm) : null;
    if (p) (ratios[llm.arch] ??= []).push(p / r.pp_tps);
  }
  ppArch = Object.fromEntries(Object.entries(ratios).map(([a, v]) => [a, median(v)]));
}
function calibrateAI() {
  calibratePP();
  kByBin = {};
  for (const b of D.chip_bins) {
    const s = chipScore(b.chip_key, "llama_tg128"), bw = binBw(b.chip_key);
    if (s && bw) kByBin[b.chip_key] = s.value * LLAMA7B_Q4_GB / bw;
  }
  const ks = Object.values(kByBin).sort((a, b) => a - b);
  kMedian = ks.length ? ks[Math.floor(ks.length / 2)] : 0.6;
}
// macOS lets the GPU wire about 2/3 of RAM up to 36 GB and about 3/4 above; `sudo sysctl iogpu.wired_limit_mb` raises it.
const usableGB = ram => ram <= 36 ? ram * 2 / 3 : ram * 0.75;
// Rough KV-cache and runtime allowance: grows with context and with model size.
const overheadGB = (size, ctx) => 1 + size * (ctx >= 32 ? 0.25 : 0.08);
// offload_gb is a lookup table (the n-gram table of Qwen4 and Qwen3.8 Flash-Next) that llama.cpp, oMLX or Unsloth's MLX patch can leave on the SSD
// and read a few rows of per word, so the context allowance and the speed use only the part that stays in memory.
const residentGB = q => q.size_gb - (q.offload_gb ?? 0);
const needGB = (q, ctx, ssd = false) => (ssd ? residentGB(q) : q.size_gb) + overheadGB(residentGB(q), ctx);
// Whole file first; with an offloadable table, the same check with the table left on the SSD.
function fitOf(q, ram, ctx) {
  const use = usableGB(ram), off = q.offload_gb != null;
  if (needGB(q, ctx) <= use) return { fit: "fits", ssd: false };
  if (off && needGB(q, ctx, true) <= use) return { fit: "fits", ssd: true };
  if (needGB(q, ctx) <= ram * 0.9) return { fit: "tight", ssd: false };
  if (off && needGB(q, ctx, true) <= ram * 0.9) return { fit: "tight", ssd: true };
  return { fit: "no", ssd: false };
}
// The biggest file of 3 bits or more that fits the default GPU limit, then a 2-bit one that fits, then the same two
// that are only "tight", else the smallest file (too big).
function bestFit(rows, ram, ctx) {
  const ok = rows.filter(r => { const b = quantBits(r.quant); return b >= 2 && b <= 8; }).sort((a, b) => b.size_gb - a.size_gb);
  const hi = r => quantBits(r.quant) >= MIN_BITS, fits = r => fitOf(r, ram, ctx).fit === "fits", tight = r => fitOf(r, ram, ctx).fit === "tight";
  return ok.find(r => hi(r) && fits(r)) ?? ok.find(fits) ?? ok.find(r => hi(r) && tight(r)) ?? ok.find(tight) ?? ok[ok.length - 1] ?? null;
}
function quantFor(llmId, qk, ram, ctx) {
  const q = AI_QUANTS[qk];
  if (q.best) return bestFit((D.llm_quants ?? []).filter(r => r.llm_id === llmId && r.format === q.format), ram, ctx);
  let best = null;
  for (const r of D.llm_quants ?? []) if (r.llm_id === llmId && r.format === q.format) {
    const sc = q.pick(r);
    if (sc && (!best || sc > best.sc)) best = { sc, r };
  }
  return best?.r ?? null;
}
const activeShare = llm => llm.arch === "moe" && llm.params_active_b ? llm.params_active_b / llm.params_total_b : 1;
function predictTps(chipKey, llm, sizeGB, ram) {
  const bw = binBw(chipKey, ram);
  if (!bw || !sizeGB) return null;
  return (kByBin[chipKey] ?? kMedian) * bw / (sizeGB * activeShare(llm));
}
// A measured row counts for a file of the same format and bit width.
const speedRows = (chipKey, llmId, q, key) => (D.llm_speed ?? []).filter(r => r.chip_key === chipKey && r.llm_id === llmId
  && r[key] != null && speedFormat(r) === q.format && quantBits(r.quant) === quantBits(q.quant));
function measuredTps(chipKey, llmId, q) {
  const rows = speedRows(chipKey, llmId, q, "tg_tps");
  return rows.length ? { tps: median(rows.map(r => r.tg_tps)), rows } : null;
}
function measuredPP(chipKey, llmId, q) {
  const rows = speedRows(chipKey, llmId, q, "pp_tps");
  return rows.length ? median(rows.map(r => r.pp_tps)) : null;
}
// Seconds before the first word of the answer: prompt tokens ÷ prompt-reading speed.
function ttft(chipKey, llm, q, promptK) {
  const m = q ? measuredPP(chipKey, llm.llm_id, q) : null;
  const pp = m ?? predictPP(chipKey, llm);
  return pp ? { s: promptK * 1000 / pp, measured: m != null } : null;
}
const secTxt = s => s < 10 ? `${(Math.round(s * 10) / 10).toFixed(1)} s` : s < 120 ? `${Math.round(s)} s` : `${(Math.round(s / 6) / 10).toFixed(1)} min`;
function ttftHtml(w) {
  if (!w) return fmt(null);
  return w.measured ? `<strong>${secTxt(w.s)}</strong>` : `<span class="est" title="Predicted from the chip's prompt-reading speed">${secTxt(w.s)}</span>`;
}
function aaIndex(llmId) {
  const v = (D.llm_scores ?? []).filter(r => r.llm_id === llmId && r.metric === "aa_index").map(r => r.value);
  return v.length ? median(v) : null;
}
// Scores on the newer AA version, for models the ranked version (aa_index) never covered. Shown, never ranked: the scales differ.
function aaNewer(llmId) {
  const v = (D.llm_scores ?? []).filter(r => r.llm_id === llmId && r.metric === "aa_index_v51").map(r => r.value);
  return v.length ? median(v) : null;
}
// Agent score (Hugging Face Local LLM Leaderboard) of the file itself, or of the nearest smaller tested file of the
// same model. A larger tested file is never used, since that would overstate this one.
const agentRows = llmId => (D.llm_agent_scores ?? []).filter(r => r.llm_id === llmId).sort((a, b) => quantBits(b.quant) - quantBits(a.quant));
function agentFor(llmId, q) {
  if (!q) return null;
  const rows = agentRows(llmId);
  const own = q.format === "gguf" ? rows.find(r => r.quant === q.quant) : null;
  if (own) return { ...own, exact: true };
  const near = rows.find(r => quantBits(r.quant) <= quantBits(q.quant));
  return near ? { ...near, exact: false } : null;
}
const agentRange = a => `${Math.round(a.ci_low)}–${Math.round(a.ci_high)}`;
function agentHtml(a) {
  if (!a) return fmt(null);
  const tip = `${a.exact ? "This file" : `Tested on a smaller file, ${a.quant} (GGUF)`}: coding ${nf.format(a.deepswe)}, terminal ${nf.format(a.tb21)}; 95% range ${agentRange(a)}; read ${a.observed}`;
  return `<span class="${a.exact ? "" : "est"}" title="${esc(tip)}">${Math.round(a.index)}</span> <span class="muted small">${agentRange(a)}</span>`;
}
// What is known about a 2-bit file: its tested score next to the best tested bigger file. It "holds up" when it lands
// inside that file's 95% range.
function lowBitTag(q) {
  const rows = agentRows(q.llm_id), own = q.format === "gguf" ? rows.find(r => r.quant === q.quant) : null;
  const big = rows.filter(r => quantBits(r.quant) >= MIN_BITS).sort((a, b) => b.index - a.index)[0];
  if (!own || !big) return `<span title="No published test of this file. Below 3 bits some models hold up and others drift or loop">quality untested</span>`;
  const vs = `agent score ${Math.round(own.index)} against ${Math.round(big.index)} for ${big.quant}`;
  return own.index >= big.ci_low ? `<span title="Tested: ${esc(vs)}, within the test's margin">holds up in tests</span>` : `<span title="Tested: ${esc(vs)}">loses quality in tests</span>`;
}
// One row per LLM for a given Mac: does it fit, and how fast.
function aiRows(v, ram, qk, ctx, promptK = 8) {
  return (D.llm_models ?? []).map(llm => {
    const q = quantFor(llm.llm_id, qk, ram, ctx);
    const size = q?.size_gb ?? null;
    const f = q ? fitOf(q, ram, ctx) : { fit: "unknown", ssd: false };
    const need = q ? needGB(q, ctx, f.ssd) : null, fit = f.fit, ssd = f.ssd;
    const meas = size != null ? measuredTps(v.chip_key, llm.llm_id, q) : null;
    const tps = meas ? meas.tps : size != null ? predictTps(v.chip_key, llm, residentGB(q), ram) : null;
    const low = q != null && quantBits(q.quant) < MIN_BITS;
    return { llm, q, size, need, fit, ssd, low, tps, measured: !!meas, aa: aaIndex(llm.llm_id), aaNew: aaNewer(llm.llm_id), agent: agentFor(llm.llm_id, q), wait: ttft(v.chip_key, llm, q, promptK) };
  });
}
// How well the prediction matches every measured row (shown in the method note).
function aiValidation() {
  const errs = [];
  for (const r of D.llm_speed ?? []) {
    const llm = (D.llm_models ?? []).find(m => m.llm_id === r.llm_id);
    const q = (D.llm_quants ?? []).find(x => x.llm_id === r.llm_id && x.quant === r.quant);
    if (!llm || !q || r.tg_tps == null) continue;
    const p = predictTps(r.chip_key, llm, residentGB(q));
    if (p) errs.push(Math.abs(p / r.tg_tps - 1));
  }
  return errs.length ? { n: errs.length, mape: median(errs) * 100 } : null;
}
function ppValidation() {
  const errs = [];
  for (const r of D.llm_speed ?? []) {
    const llm = (D.llm_models ?? []).find(m => m.llm_id === r.llm_id);
    const p = llm && r.pp_tps ? predictPP(r.chip_key, llm) : null;
    if (p) errs.push(Math.abs(p / r.pp_tps - 1));
  }
  return errs.length ? { n: errs.length, mape: median(errs) * 100 } : null;
}
// Find-my-Mac factor: the highest intelligence index among models whose best GGUF file of 3 bits or more fits the RAM
// and runs at USABLE_TPS or faster. Without LLM data it falls back to memory bandwidth.
function aiCapability(v, ram = v.base_ram_gb) {
  if (!(D.llm_models ?? []).length) return binBw(v.bin?.chip_key, ram);
  if (!kByBin) calibrateAI();
  const ok = aiRows(v, ram, "best", 8).filter(r => r.fit === "fits" && !r.low && r.tps >= USABLE_TPS && r.aa != null);
  return ok.length ? Math.max(...ok.map(r => r.aa)) : 0;
}
const FIT_LABEL = { fits: "Fits", tight: "Tight", no: "Too big", unknown: "No size data" };
function fitHtml(f) {
  return `<span class="fit-tag ${f}">${FIT_LABEL[f]}</span>`;
}
const SSD_TIP = {
  gguf: "Runs in llama.cpp with the n-gram table read from the SSD: --load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU",
  mlx: "Needs oMLX (SSD N-gram Offload) or, for Qwen4, Unsloth's MLX patch / Unsloth Desktop; plain mlx-lm and LM Studio load the whole file",
};
function quantHtml(q, runs = true, ssd = false) {
  if (!q) return fmt(null);
  const b = quantBits(q.quant), low = runs && b < MIN_BITS;
  const tags = [/bit/i.test(q.quant) ? null : `${nf.format(b)}-bit`, low ? lowBitTag(q) : null,
    runs && ssd ? `<span title="${esc(SSD_TIP[q.format] ?? SSD_TIP.gguf)}">${nf.format(q.offload_gb)} GB n-gram table on SSD</span>` : null].filter(Boolean);
  return `${esc(q.quant)}${tags.length ? ` <span class="muted">${tags.join(", ")}</span>` : ""}`;
}
function tpsHtml(r) {
  if (r.tps == null) return fmt(null);
  const t = nf.format(r.tps);
  return r.measured ? `<strong>${t}</strong>` : `<span class="est" title="Predicted from memory bandwidth">${t}</span>`;
}
// Put each label (smartest model first) on the first side that clears the plot edge, every dot and the labels already placed.
// The three smartest always get a label; any other label with no free side is left off (null) rather than overlap.
const measureCtx = document.createElement("canvas").getContext("2d");
function placeLabels(c, pts, top, guess) {
  measureCtx.font = `11px ${getComputedStyle(document.body).fontFamily}`;
  const px = pts.map(r => c.convertToPixel({ seriesIndex: 0 }, [r.tps, r.aa]));
  const dots = px.map(([x, y]) => ({ x0: x - 8, x1: x + 8, y0: y - 8, y1: y + 8 }));
  const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const W = c.getWidth(), H = c.getHeight(), pos = [...guess];
  // The rotated "10 tok/s" label runs down the left of its line from the top of the plot.
  const xm = c.convertToPixel({ seriesIndex: 0 }, [USABLE_TPS, 0])[0];
  const placed = [{ x0: xm - 16, x1: xm, y0: 0, y1: 100 }];
  const order = pts.map((r, i) => i).filter(i => top.has(pts[i].llm.llm_id)).sort((a, b) => pts[b].aa - pts[a].aa);
  for (const [rank, i] of order.entries()) {
    const [x, y] = px[i], w = measureCtx.measureText(pts[i].llm.name).width + 4, h = 14, g = 12;
    const box = {
      right: { x0: x + g, x1: x + g + w, y0: y - h / 2, y1: y + h / 2 },
      left: { x0: x - g - w, x1: x - g, y0: y - h / 2, y1: y + h / 2 },
      top: { x0: x - w / 2, x1: x + w / 2, y0: y - g - h, y1: y - g },
      bottom: { x0: x - w / 2, x1: x + w / 2, y0: y + g, y1: y + g + h },
    };
    const sides = [guess[i], guess[i] === "left" ? "right" : "left", "top", "bottom"];
    const free = sides.find(s => { const b = box[s]; return b.x0 >= 40 && b.x1 <= W - 4 && b.y0 >= 0 && b.y1 <= H - 44 && !placed.some(o => hit(o, b)) && !dots.some((d, j) => j !== i && hit(d, b)); });
    pos[i] = free ?? (rank < 3 ? guess[i] : null);
    if (pos[i]) placed.push(box[pos[i]]);
  }
  return pos;
}

// Agent score against Mac RAM: every tested file at the smallest RAM option that holds it, and the best score per RAM size.
function ramLadder(ctx) {
  const rams = [...new Set(variants.flatMap(v => v.ramOpts))].sort((a, b) => a - b);
  const pts = [];
  for (const a of D.llm_agent_scores ?? []) {
    const llm = D.llm_models.find(m => m.llm_id === a.llm_id);
    const q = D.llm_quants.find(r => r.llm_id === a.llm_id && r.format === "gguf" && r.quant === a.quant);
    const i = q ? rams.findIndex(r => fitOf(q, r, ctx).fit === "fits") : -1;
    if (i >= 0) pts.push({ a, llm, q, i, x: i, ssd: fitOf(q, rams[i], ctx).ssd });
  }
  pts.sort((p, r) => r.a.index - p.a.index);
  const best = rams.map((_, i) => pts.find(p => p.i <= i) ?? null);
  // Dots at the same RAM with nearly the same score sit side by side.
  const placed = [];
  for (const p of pts) {
    const taken = placed.filter(o => o.i === p.i && Math.abs(o.a.index - p.a.index) < 4).map(o => o.x);
    p.x = [0, 0.17, -0.17, 0.34, -0.34].map(d => p.i + d).find(x => !taken.includes(x)) ?? p.i;
    placed.push(p);
  }
  return { rams, pts, best };
}
const fileLabel = p => `${p.llm.name.replace(/ \(.*\)| Preview/g, "")}, ${quantBits(p.a.quant)}-bit`;
function renderRamChart(v, ram, ctx) {
  const { rams, pts, best } = ramLadder(ctx);
  const c = chart("ai-ram-chart"); c.clear();
  if (!pts.length) return;
  const o = baseOpts(), n = rams.length, color = css("--s1"), sel = rams.indexOf(ram);
  const steps = best.map((p, i) => ({ p, i })).filter(s => s.p && s.p !== best[s.i - 1]);
  const lead = new Set(steps.map(s => s.p));
  const narrow = c.getWidth() < 560;
  const tip = p => {
    const tps = fitOf(p.q, ram, ctx).fit === "fits" ? predictTps(v.chip_key, p.llm, residentGB(p.q), ram) : null;
    return `<strong>${esc(p.llm.name)}</strong> <span class="muted">${esc(p.a.quant)} · ${nf.format(p.q.size_gb)} GB${p.ssd ? `, ${nf.format(p.q.offload_gb)} GB on SSD` : ""}</span><br>Agent score ${nf.format(p.a.index)} <span class="muted">(95% range ${agentRange(p.a)})</span><br>Fits from ${rams[p.i]} GB${tps ? `<br>About ${nf.format(tps)} tok/s on the selected Mac (predicted)` : ""}`;
  };
  const dot = (p, on) => ({ value: [p.x, p.a.index], p, itemStyle: on ? { color, borderColor: css("--surface"), borderWidth: 2 } : { color: css("--surface"), borderColor: css("--ink-2"), borderWidth: 1.5 } });
  // Steps run to the right edge, so the flat part (more RAM, no better tested model) is visible.
  const line = best.map((p, i) => p && [i, p.a.index]).filter(Boolean);
  line.push([n - 0.5, line[line.length - 1][1]]);
  c.setOption({
    ...o, grid: { left: 40, right: 12, top: 28, bottom: 44 },
    tooltip: { ...o.tooltip, trigger: "item", formatter: x => x.data?.p ? tip(x.data.p) : "" },
    xAxis: { type: "value", min: -0.5, max: n - 0.5, interval: 0.5, name: "Mac RAM (GB)", nameLocation: "middle", nameGap: 28, ...o.axisCommon, splitLine: { show: false }, axisTick: { show: false },
      axisLabel: { ...o.axisCommon.axisLabel, hideOverlap: false, showMinLabel: false, showMaxLabel: false, formatter: x => Number.isInteger(x) ? String(rams[x] ?? "") : "" } },
    yAxis: { type: "value", min: 0, max: 100, interval: 20, ...o.axisCommon, axisLine: { show: false } },
    series: [
      { type: "line", step: "end", data: line, showSymbol: false, silent: true, lineStyle: { color, width: 2 }, z: 2,
        markArea: sel >= 0 ? { silent: true, itemStyle: { color: css("--ink-2"), opacity: 0.1 }, label: { show: true, position: "insideTop", color: css("--ink-2"), fontSize: 11, formatter: narrow ? "Yours" : "Selected Mac" }, data: [[{ xAxis: sel - 0.5 }, { xAxis: sel + 0.5 }]] } : undefined },
      { type: "scatter", symbolSize: 10, z: 3, data: pts.filter(p => !lead.has(p)).map(p => dot(p, false)) },
      { type: "scatter", symbolSize: 13, z: 4, data: steps.map((s, k) => ({ ...dot(s.p, true),
        label: { show: true, formatter: narrow ? fileLabel(s.p).replace(", ", "\n") : fileLabel(s.p), position: narrow && k > 0 && k < steps.length - 1 ? "left" : "top", distance: 8, color: css("--ink"), fontSize: 11 } })) },
    ],
  });
  const top = steps[steps.length - 1];
  $("#ai-ram-note").textContent = `The line is the best tested score each RAM size can hold with ${ctx === 8 ? "an" : "a"} ${ctx}k-token context; ${top.i < n - 1 ? `among the models tested so far, nothing scores higher above ${rams[top.i]} GB` : `the best one needs ${rams[top.i]} GB`}. This is about memory only: speed depends on the chip, so check it in the table below. Coding agents often fill far more than ${ctx}k tokens, which needs more memory still. Scores carry a margin of about ±7 points, so small gaps mean little. DeepSeek V4.1 Flash scores highest on the leaderboard but fits no MacBook.`;
  $("#ai-ram-table").innerHTML = `<table><thead><tr><th class="num">Mac RAM</th><th>Best tested model</th><th>File</th><th class="num">Agent score</th></tr></thead><tbody>`
    + rams.map((r, i) => { const p = best[i]; return `<tr><td class="num">${r} GB</td><td>${p ? esc(p.llm.name) : "No tested model fits"}</td><td>${p ? quantHtml(p.q, true, fitOf(p.q, r, ctx).ssd) : fmt(null)}</td><td class="num">${agentHtml(p ? { ...p.a, exact: true } : null)}</td></tr>`; }).join("") + "</tbody></table>";
}

function renderAI() {
  if (!kByBin) calibrateAI();
  const has = (D.llm_models ?? []).length > 0;
  $("#ai-empty").hidden = has; $("#ai-body").hidden = !has;
  if (!has) return;
  const vid = variantById[state.aiv] ? state.aiv : (variants.find(v => v.current && v.tier === "pro") ?? variants[variants.length - 1]).id;
  const v = variantById[vid];
  const ram = v.ramOpts.includes(+state.air) ? +state.air : v.base_ram_gb;
  const qk = AI_QUANTS[state.aiq] ? state.aiq : "best", ctx = AI_CTX[state.aictx] ? +state.aictx : 8;
  const pk = Math.min(AI_PROMPT[state.aip] ? +state.aip : 8, ctx);
  $("#ai-mac").value = vid; $("#ai-quant").value = qk; $("#ai-ctx").value = String(ctx);
  for (const o of $("#ai-prompt").options) o.disabled = +o.value > ctx;
  $("#ai-prompt").value = String(pk);
  $("#ai-ram").innerHTML = v.ramOpts.map(r => `<option value="${r}" ${r === ram ? "selected" : ""}>${r} GB${r === v.base_ram_gb ? " (base)" : ""}</option>`).join("");

  const rows = aiRows(v, ram, qk, ctx, pk);
  const ok = rows.filter(r => r.fit === "fits");
  const usable = ok.filter(r => !r.low && r.tps != null && r.tps >= USABLE_TPS);
  const bestSmart = [...usable].filter(r => r.aa != null).sort((a, b) => b.aa - a.aa)[0];
  $("#ai-stats").innerHTML = [
    { k: "Memory for models", v: `${nf.format(usableGB(ram))} GB`, sub: `of ${ram} GB by default` },
    { k: "Models that fit", v: `${ok.length}`, sub: `of ${rows.length}, with ${ctx === 8 ? "an" : "a"} ${ctx}k-token context` },
    { k: `Smartest at ${USABLE_TPS}+ tok/s`, v: bestSmart ? `<span class="name">${esc(bestSmart.llm.name)}</span>` : "None", sub: bestSmart ? `index ${nf.format(bestSmart.aa)} · ${nf.format(bestSmart.tps)} tok/s` : "" },
  ].map(x => `<div><dt>${esc(x.k)}</dt><dd>${x.v}${x.sub ? ` <span>${esc(x.sub)}</span>` : ""}</dd></div>`).join("");

  // Smartness vs speed for the models that fit.
  const pts = ok.filter(r => r.tps != null && r.aa != null);
  const unplotted = ok.length - pts.length;
  $("#ai-chart-note").textContent = unplotted
    ? `${unplotted} more model${unplotted === 1 ? " fits" : "s fit"} this Mac but ${unplotted === 1 ? "has" : "have"} no intelligence score on the ranked version (v5.0.2)${ok.some(r => r.tps == null) ? " or speed" : ""}, so ${unplotted === 1 ? "it appears" : "they appear"} only in the table below.`
    : "";
  const c = chart("ai-chart"); c.clear();
  const o = baseOpts();
  if (!pts.length) {
    c.setOption({ title: { text: "No model that fits has both a speed and a score yet", left: "center", top: "middle", textStyle: { color: css("--ink-2"), fontSize: 14 } } });
  } else {
    const color = css("--s1");
    const top = new Set([...pts].sort((a, b) => b.aa - a.aa).slice(0, 12).map(r => r.llm.llm_id));
    const logs = pts.map(r => Math.log(r.tps)), mid = Math.exp((Math.min(...logs) + Math.max(...logs)) / 2);
    const series = pos => [{
      type: "scatter", symbolSize: 13,
      data: pts.map((r, i) => ({
        value: [r.tps, r.aa], r,
        itemStyle: r.measured ? { color, borderColor: css("--surface"), borderWidth: 2 } : { color: css("--surface"), borderColor: color, borderWidth: 2.5 },
        label: { show: top.has(r.llm.llm_id) && pos[i] != null, formatter: r.llm.name, position: pos[i] ?? "right", distance: 6, color: css("--ink-2"), fontSize: 11 },
      })),
      markLine: { symbol: "none", silent: true, lineStyle: { color: css("--ink-2"), type: [6, 4], width: 1 }, label: { formatter: `${USABLE_TPS} tok/s`, position: "insideEndTop", color: css("--ink-2"), fontSize: 11 }, data: [{ xAxis: USABLE_TPS }] },
    }];
    // First guess: labels on the right half of the (log) axis sit left of their dot.
    const guess = pts.map(r => r.tps > mid ? "left" : "right");
    c.setOption({
      ...o, grid: { left: 40, right: 24, top: 36, bottom: 44 },
      tooltip: { ...o.tooltip, trigger: "item", formatter: p => { const r = p.data.r; return `<strong>${esc(r.llm.name)}</strong> <span class="muted">${esc(r.q.quant)} · ${nf.format(r.size)} GB${r.ssd ? `, ${nf.format(r.q.offload_gb)} GB on SSD` : ""}</span><br>${nf.format(r.tps)} tok/s ${r.measured ? "(measured)" : "(predicted)"}<br>Intelligence index ${nf.format(r.aa)}`; } },
      xAxis: { type: "log", min: 10 ** Math.floor(Math.log10(Math.min(USABLE_TPS, ...pts.map(r => r.tps)) * 0.8)), name: "tokens / second (log)", nameLocation: "middle", nameGap: 28, ...o.axisCommon, axisLabel: { ...o.axisCommon.axisLabel, formatter: x => nf.format(x) } },
      yAxis: { type: "value", min: 0, ...o.axisCommon },
      series: series(guess),
    });
    c.setOption({ series: series(placeLabels(c, pts, top, guess)) });
  }

  const order = { fits: 0, tight: 1, no: 2, unknown: 3 };
  const sorted = [...rows].sort((a, b) => order[a.fit] - order[b.fit] || (b.aa ?? -1) - (a.aa ?? -1) || (b.tps ?? 0) - (a.tps ?? 0));
  $("#ai-table").innerHTML = `<table><thead><tr><th>Model</th><th class="num">Parameters</th><th>Quant</th><th class="num">File GB</th><th>On this Mac</th><th class="num">tok/s</th><th class="num">First word, ${pk}k prompt</th><th class="num">Intelligence index</th><th class="num">Agent score</th><th>Released</th></tr></thead><tbody>`
    + sorted.map(r => `<tr class="${r.fit}"><td>${esc(r.llm.name)}</td><td class="num">${nf.format(r.llm.params_total_b)}B${r.llm.arch === "moe" ? ` <span class="muted">(${nf.format(r.llm.params_active_b)}B active)</span>` : ""}</td><td>${quantHtml(r.q, r.fit !== "no", r.ssd)}</td><td class="num">${r.size != null ? nf.format(r.size) : fmt(null)}</td><td>${fitHtml(r.fit)}</td><td class="num">${r.fit === "no" ? fmt(null) : tpsHtml(r)}</td><td class="num">${r.fit === "no" ? fmt(null) : ttftHtml(r.wait)}</td><td class="num">${r.aa != null ? nf.format(r.aa) : r.aaNew != null ? `<span class="muted" title="Scored only on version 5.1, which is not comparable with the 5.0.2 scores in this column, so it is not ranked">${nf.format(r.aaNew)} (v5.1)</span>` : fmt(null)}</td><td class="num">${r.fit === "no" ? fmt(null) : agentHtml(r.agent)}</td><td class="nowrap">${esc(r.llm.released ?? "")}</td></tr>`).join("")
    + "</tbody></table>";

  renderRamChart(v, ram, ctx);

  // Which Mac for a chosen model.
  // Default: the smartest model that at least one MacBook can hold.
  const maxRam = Math.max(...variants.map(x => x.maxRam)), maxUse = usableGB(maxRam), qd = AI_QUANTS[qk];
  const holdable = m => { const qq = quantFor(m.llm_id, qk, maxRam, ctx); return qq && quantBits(qq.quant) >= MIN_BITS && fitOf(qq, maxRam, ctx).fit === "fits"; };
  const lid = (D.llm_models.find(m => m.llm_id === state.ail) ?? [...D.llm_models].filter(holdable).sort((a, b) => (aaIndex(b.llm_id) ?? -1) - (aaIndex(a.llm_id) ?? -1))[0] ?? D.llm_models[0]).llm_id;
  const llm = D.llm_models.find(m => m.llm_id === lid);
  const scope = state.aiscope ?? "all";
  $("#ai-llm").value = lid; $("#ai-scope").value = scope;
  const files = (D.llm_quants ?? []).filter(r => r.llm_id === lid && r.format === qd.format);
  const fixedQ = qd.best ? null : quantFor(lid, qk);
  // Fixed file: the smallest RAM option that holds it. Best that fits: the smallest RAM option that holds a 4-bit or
  // better file (3-bit, then 2-bit, only where nothing bigger fits on that Mac), with the biggest file that RAM holds.
  const pickFor = mv => {
    const opts = [...mv.ramOpts].sort((a, b) => a - b);
    if (fixedQ) { const r = opts.find(x => fitOf(fixedQ, x, ctx).fit === "fits"); return r == null ? null : { q: fixedQ, r, ssd: fitOf(fixedQ, r, ctx).ssd }; }
    for (const floor of [4, MIN_BITS, 2]) for (const r of opts) {
      const q = bestFit(files, r, ctx), f = q && fitOf(q, r, ctx);
      if (q && quantBits(q.quant) >= floor && f.fit === "fits") return { q, r, ssd: f.ssd };
    }
    return null;
  };
  let macs = [];
  for (const mv of variants) {
    if (scope === "new" && !mv.current) continue;
    const pick = pickFor(mv);
    if (!pick) continue;
    const { q, r, ssd } = pick;
    const meas = measuredTps(mv.chip_key, lid, q);
    const tps = meas ? meas.tps : predictTps(mv.chip_key, llm, residentGB(q), r);
    const pr = priceFor(mv, "any");
    macs.push({ mv, r, q, ssd, tps, measured: !!meas, pr, wait: ttft(mv.chip_key, llm, q, pk) });
  }
  macs.sort((a, b) => (b.tps ?? 0) - (a.tps ?? 0));
  const common = `${macs.length} configurations can hold it; each row groups the bodies with the same chip, RAM, file and speed. Prices are tracked for the base RAM only, so where more is needed the price shown is the base one plus a RAM upgrade.`;
  $("#ai-macs-note").textContent = !files.length ? `No ${qd.format.toUpperCase()} file size recorded for ${llm.name}.`
    : fixedQ ? `${llm.name} as ${fixedQ.quant} is ${nf.format(fixedQ.size_gb)} GB and needs about ${nf.format(needGB(fixedQ, ctx))} GB with ${ctx === 8 ? "an" : "a"} ${ctx}k-token context, at the smallest RAM option that holds it. ${common}`
    : qd.best ? `Each Mac is shown at its smallest RAM option that holds a 4-bit or better ${qd.format.toUpperCase()} file of ${llm.name} with ${ctx === 8 ? "an" : "a"} ${ctx}k-token context (3-bit, then 2-bit, only where nothing bigger fits), using the biggest file that RAM holds. ${common}`
    : `No ${qd.label} file size recorded for ${llm.name}.`;
  // As on Upgrade: the same chip, RAM and speed is one row listing every body with its cheapest price.
  const groups = new Map();
  for (const m of macs) {
    const key = `${m.mv.chip_key}|${m.r}|${m.q.quant}|${m.ssd}|${m.tps == null ? "" : m.tps.toFixed(1)}`;
    if (!groups.has(key)) groups.set(key, { chip: m.mv.chip, bin: m.mv.bin, tier: m.mv.tier, r: m.r, q: m.q, ssd: m.ssd, tps: m.tps, measured: m.measured, wait: m.wait, bodies: [] });
    groups.get(key).bodies.push(m);
  }
  const rowsG = [...groups.values()];
  rowsG.forEach(g => g.bodies.sort((a, b) => (a.pr?.p ?? Infinity) - (b.pr?.p ?? Infinity)));
  const maxT = Math.max(...rowsG.map(g => g.tps ?? 0), 1);
  $("#ai-macs-groups").innerHTML = rowsG.map(g => {
    const slow = g.tps != null && g.tps < USABLE_TPS;
    return `<article class="upg-row ai-group">
      <div class="upg-head">${chipTile(g.chip, "sm")}<div class="upg-name"><strong>${esc(g.chip.name)}</strong><span class="muted">${g.bin.cpu_cores}-core CPU · ${g.bin.gpu_cores}-core GPU · needs ${g.r} GB · ${quantHtml(g.q, true, g.ssd)}</span>${g.wait ? `<span class="ai-wait">First word after ~${secTxt(g.wait.s)} for ${pk === 8 ? "an" : "a"} ${pk}k-token prompt (${g.wait.measured ? "measured" : "predicted"})${g.chip.gpu_neural_accel ? " · GPU Neural Accelerators" : ""}</span>` : ""}</div>
        <div class="upg-val ${slow ? "down" : ""}">${g.tps != null ? nf.format(g.tps) : "—"}<small>tok/s, ${g.measured ? "measured" : "predicted"}${slow ? " · below " + USABLE_TPS : ""}</small></div></div>
      <div class="upg-bar" role="img" aria-label="${g.tps != null ? nf.format(g.tps) : "no"} tokens per second"><span style="width:${Math.max(2, (g.tps ?? 0) / maxT * 100)}%;background:var(${slow ? "--neg" : TIER[g.tier].color})"></span></div>
      <ul class="upg-bodies">${g.bodies.map(b => `<li><span>${esc(modelShort(b.mv.model))}</span>${b.pr ? `<b>${b.r > b.mv.base_ram_gb ? "from " : ""}${usd.format(b.pr.p)}</b><small>${MK_LABEL[b.pr.mk]}${b.r > b.mv.base_ram_gb ? " + RAM upgrade" : ""}</small>` : "<small>no price</small>"}</li>`).join("")}</ul>
    </article>`;
  }).join("");
  $("#ai-macs-count").textContent = rowsG.length ? `${rowsG.length} results across ${macs.length} configurations` : "";
  $("#ai-macs").innerHTML = macs.length ? `<table><thead><tr><th>Mac</th><th class="num">RAM needed</th><th>File</th><th class="num">tok/s</th><th class="num">First word, ${pk}k prompt</th><th class="num">Cheapest price</th></tr></thead><tbody>`
    + macs.map(m => `<tr><td>${esc(m.mv.label)}</td><td class="num">${m.r} GB${m.r > m.mv.base_ram_gb ? ' <span class="muted">(upgrade)</span>' : ""}</td><td>${quantHtml(m.q, true, m.ssd)}</td><td class="num">${tpsHtml(m)}</td><td class="num">${ttftHtml(m.wait)}</td><td class="num">${m.pr ? `${m.r > m.mv.base_ram_gb ? "from " : ""}${usd.format(m.pr.p)} <span class="muted">${m.pr.mk === "msrp" ? "new" : m.pr.mk}${m.r > m.mv.base_ram_gb ? " + RAM upgrade" : ""}</span>` : fmt(null)}</td></tr>`).join("")
    + "</tbody></table>" : "";

  const val = aiValidation(), pv = ppValidation();
  $("#ai-note").textContent = `Speeds in bold are measured; the rest are predicted from memory bandwidth, calibrated per chip on llama.cpp's Llama 7B test${val ? `, and land within ${nf.format(val.mape)}% of the ${val.n} measured results in this guide (median error)` : ""}. "First word" is the wait while the Mac reads ${pk === 8 ? "an" : "a"} ${pk}k-token prompt, from the chip's computing power on the same test${pv ? `; it lands within ${nf.format(pv.mape)}% of ${pv.n} measured results (median error)` : ""}, and longer documents take longer still. "Fits" uses the default GPU memory limit and a rough allowance for the context; "Tight" fits only after raising that limit. "Best that fits" picks, for each model, the biggest file of 3 bits or more that fits this RAM (2-bit only when nothing bigger fits, and never counted as the smartest); the intelligence index is measured on the full model, and files of 4 bits or more lose little of it. The agent score is a separate test of the file itself (coding and terminal tasks); in italics it comes from a smaller file of the same model. It is not used for ranking. A measured speed counts for files of the same format and bit width. The n-gram table of Qwen4 and Qwen3.8 Flash-Next is a lookup table: llama.cpp, oMLX or (Qwen4 only) Unsloth's MLX patch can leave it on the SSD (plain mlx-lm and LM Studio's MLX engine load it into memory), so such a file also fits when the rest of it does (marked "on SSD"), and its speed is predicted from the rest.`;
}

// ---------- view: timeline ----------
function renderTimeline() {
  const ms = [...D.models].sort((a, b) => a.announced.localeCompare(b.announced));
  let year = null, html = "";
  for (const m of ms) {
    const y = m.announced.slice(0, 4);
    if (y !== year) { html += `<li class="yearrow"><div class="year">${y}</div></li>`; year = y; }
    const vs = variants.filter(v => v.model_id === m.model_id);
    const tierRank = t => Object.keys(TIER).indexOf(t);
    const chipNames = [...new Set([...vs].sort((a, b) => tierRank(a.tier) - tierRank(b.tier)).map(v => v.chip?.name))].join(", ");
    const cmpIds = [...vs].sort((a, b) => tierRank(a.tier) - tierRank(b.tier)).slice(0, 4).map(v => v.id).join(",");
    const from = vs.map(v => v.launch_price_usd).filter(Boolean);
    const [yy, mo, dd] = m.announced.split("-");
    const until = m.discontinued ? ` · sold until ${MONTHS[+m.discontinued.slice(5, 7) - 1]} ${m.discontinued.slice(0, 4)}` : "";
    html += `<li class="${esc(m.status)}">${photo(m, "sm")}<div><a class="t-link" href="#view=compare&ids=${encodeURIComponent(cmpIds)}" title="Compare its chip options"><strong>${esc(m.name)}</strong></a>${m.status === "shipping" ? ' <span class="tag on-sale">On sale</span>' : ""}<span class="meta">${dd ? +dd + " " : ""}${MONTHS[+mo - 1]} ${yy} · ${esc(chipNames)}${from.length ? ` · from ${usd.format(Math.min(...from))}` : ""}${until}</span></div></li>`;
  }
  $("#t-list").innerHTML = html;
}

// ---------- view: sources ----------
function renderSources() {
  const usedFor = im => im.applies_to.split(";").map(id => models[id]?.name ?? id);
  $("#img-table").innerHTML = `<table><thead><tr><th>Photo</th><th>Used for</th><th>Author</th><th>Licence</th></tr></thead><tbody>`
    + (D.images ?? []).map(im => `<tr><td><a href="${esc(sourcesById[im.source_id]?.url)}" target="_blank" rel="noopener">${photo({ model_id: im.applies_to.split(";")[0] }, "sm")}</a></td><td class="small">${usedFor(im).map(esc).join("<br>")}</td><td>${esc(im.author)}</td><td>${im.license_url ? `<a href="${esc(im.license_url)}" target="_blank" rel="noopener">${esc(im.license)}</a>` : esc(im.license)}</td></tr>`).join("")
    + "</tbody></table>";
  const used = id => ["chips", "chip_bins", "models", "variants", "benchmarks", "prices", "gotchas", "images", "llm_models", "llm_quants", "llm_scores", "llm_speed", "llm_agent_scores"].reduce((n, k) => n + (D[k] ?? []).filter(r => r.source_id === id).length, 0)
    + D.chips.filter(c => c.bandwidth_source_id === id).length;
  const q = normQ(state.sq ?? "");
  if (document.activeElement !== $("#s-q")) $("#s-q").value = state.sq ?? "";
  const list = [...D.sources].filter(s => !q || normQ(`${s.title} ${s.publisher} ${s.url}`).includes(q)).sort((a, b) => a.publisher.localeCompare(b.publisher));
  $("#s-count").textContent = q ? `${list.length} of ${D.sources.length} sources` : `${D.sources.length} sources`;
  $("#s-table").innerHTML = `<table><thead><tr><th>Source</th><th>Publisher</th><th class="num">Data points</th><th>Read on</th></tr></thead><tbody>`
    + (list.length ? "" : `<tr><td class="empty-row" colspan="4">No source matches “${esc(state.sq)}”.</td></tr>`)
    + list.map(s => `<tr><td><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></td><td>${esc(s.publisher)}</td><td class="num">${used(s.source_id)}</td><td>${esc(s.accessed ?? "")}</td></tr>`).join("")
    + "</tbody></table>";
}

const RENDER = { chips: renderChips, models: renderModels, compare: renderCompare, find: renderFind, upgrade: renderUpgrade, ai: renderAI, timeline: renderTimeline, sources: renderSources };

// ---------- wiring ----------
function bind(sel, ev, fn) { document.querySelectorAll(sel).forEach(el => el.addEventListener(ev, fn)); }
function setState(patch) { Object.assign(state, patch); writeHash(); RENDER[state.view]?.(); }

function wire() {
  bind("nav.tabs button", "click", e => setView(e.currentTarget.dataset.view, true));
  // popstate covers Back/Forward and hash links alike.
  window.addEventListener("popstate", () => { readHash(); setView(state.view); });

  const themeNow = () => document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const themeLabel = () => $("#theme-toggle").setAttribute("aria-label", `Switch to ${themeNow() === "dark" ? "light" : "dark"} mode`);
  themeLabel();
  $("#theme-toggle").addEventListener("click", () => {
    document.documentElement.dataset.theme = themeNow() === "dark" ? "light" : "dark";
    localStorage.setItem("theme", document.documentElement.dataset.theme);
    themeLabel();
    RENDER[state.view]?.();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { themeLabel(); RENDER[state.view]?.(); });

  // chips
  $("#c-metric").innerHTML = chipMetricsAvailable().map(k => `<option value="${k}">${CHIP_METRICS[k].label}</option>`).join("");
  $("#c-metric").addEventListener("change", e => setState({ cm: e.target.value }));
  bind("#view-chips [data-mode]", "click", e => setState({ cmode: e.currentTarget.dataset.mode }));
  $("#c-zero").addEventListener("change", e => setState({ czero: e.target.checked ? "1" : "0" }));
  $("#c-log").addEventListener("change", e => setState({ clog: e.target.checked ? "1" : "0" }));
  $("#c-ultra").addEventListener("change", e => setState({ cultra: e.target.checked ? "1" : "0" }));

  // models
  const years = [...new Set(variants.map(v => v.year))].sort();
  $("#m-year").innerHTML = `<option value="">Any</option>` + years.map(y => `<option>${y}</option>`).join("");
  $("#m-q").addEventListener("input", e => setState({ mq: e.target.value }));
  $("#m-line").addEventListener("change", e => setState({ mline: e.target.value }));
  $("#m-tier").addEventListener("change", e => setState({ mtier: e.target.value }));
  $("#m-year").addEventListener("change", e => setState({ myear: e.target.value }));
  $("#m-current").addEventListener("change", e => setState({ mcur: e.target.checked ? "1" : "" }));
  $("#m-table").addEventListener("click", e => {
    const th = e.target.closest("th.sortable");
    if (th) setState({ msort: th.dataset.k, mdir: state.msort === th.dataset.k && state.mdir !== "asc" ? "asc" : "desc" });
    if (e.target.id === "m-clear") setState({ mq: "", mline: "", mtier: "", myear: "", mcur: "" });
  });
  $("#m-table").addEventListener("change", e => {
    const id = e.target.dataset.id; if (!id) return;
    if (e.target.checked) {
      if (selected.size >= 4) { e.target.checked = false; $("#m-limit").textContent = "Compare holds four Macs. Untick one to add another."; return; }
      selected.add(id);
    } else selected.delete(id);
    $("#m-limit").textContent = "";
    updateCompareBtn();
  });
  $("#m-compare").addEventListener("click", () => { state.ids = [...selected].join(","); setView("compare"); });

  // compare
  $("#cmp-pickers").addEventListener("change", e => {
    const ids = state.ids.split(","); ids[+e.target.dataset.i] = e.target.value; setState({ ids: ids.join(",") });
  });
  $("#cmp-pickers").addEventListener("click", e => {
    const ids = state.ids.split(",");
    if (e.target.id === "cmp-add") { const next = variants.find(v => !ids.includes(v.id) && v.current) ?? variants.find(v => !ids.includes(v.id)); if (next) ids.push(next.id); setState({ ids: ids.join(",") }); }
    if (e.target.dataset.rm != null) { ids.splice(+e.target.dataset.rm, 1); setState({ ids: ids.join(",") }); }
  });

  // find
  $("#f-use").innerHTML = Object.entries(USES).map(([k, u]) => `<option value="${k}">${u.label}</option>`).join("");
  const clearW = () => { for (const k of Object.keys(FACTORS)) delete state["w_" + k]; };
  let budgetTimer;
  const setBudget = el => { const x = Math.round(+el.value); if (el.value.trim() !== "" && Number.isFinite(x)) setState({ budget: String(Math.max(0, x)) }); };
  let sourceTimer;
  $("#s-q").addEventListener("input", e => { clearTimeout(sourceTimer); sourceTimer = setTimeout(() => setState({ sq: e.target.value }), 200); });
  $("#f-more-toggle").addEventListener("click", e => {
    const open = e.currentTarget.getAttribute("aria-expanded") !== "true";
    e.currentTarget.setAttribute("aria-expanded", open);
    $(".find-panel").classList.toggle("open", open);
  });
  $("nav.tabs").addEventListener("scroll", tabFade, { passive: true });
  addEventListener("resize", tabFade);
  $("#f-results").addEventListener("click", e => { const b = e.target.closest("[data-setbudget]"); if (b) setState({ budget: b.dataset.setbudget }); });
  $("#f-budget").addEventListener("input", e => { clearTimeout(budgetTimer); budgetTimer = setTimeout(() => setBudget(e.target), 250); });
  // On leaving the field, an empty or invalid entry snaps back to the last valid budget.
  $("#f-budget").addEventListener("change", e => { clearTimeout(budgetTimer); setBudget(e.target); e.target.value = state.budget ?? 1200; });
  $("#f-market").addEventListener("change", e => setState({ market: e.target.value }));
  $("#f-use").addEventListener("change", e => { clearW(); setState({ use: e.target.value }); renderFindWeights(); });
  $("#f-size").addEventListener("change", e => setState({ size: e.target.value }));
  $("#f-ram").addEventListener("change", e => setState({ ram: e.target.value }));
  $("#f-displays").addEventListener("change", e => setState({ disp: e.target.checked ? "1" : "" }));
  $("#f-fan").addEventListener("change", e => setState({ fan: e.target.checked ? "1" : "" }));
  $("#f-supported").addEventListener("change", e => setState({ sup: e.target.checked ? "" : "0" }));
  bind("#view-find [data-sort]", "click", e => setState({ fsort: e.currentTarget.dataset.sort }));
  $("#f-weights").addEventListener("input", e => {
    const k = e.target.dataset.w; if (!k) return;
    e.target.previousElementSibling.textContent = e.target.value;
    setState({ ["w_" + k]: e.target.value });
  });
  $("#f-weights").addEventListener("click", e => { if (e.target.id === "f-reset") { clearW(); setState({}); renderFindWeights(); } });

  // upgrade
  $("#u-current").innerHTML = variants.map(v => `<option value="${esc(v.id)}">${esc(v.label)}</option>`).join("");
  $("#u-metric").innerHTML = Object.entries(UPG_METRICS).map(([k, l]) => `<option value="${k}">${l}</option>`).join("");
  $("#u-current").addEventListener("change", e => setState({ ucur: e.target.value }));
  $("#u-metric").addEventListener("change", e => setState({ um: e.target.value }));
  $("#u-scope").addEventListener("change", e => setState({ uscope: e.target.value }));
  $("#u-samegen").addEventListener("change", e => setState({ usame: e.target.checked ? "1" : "" }));
  document.querySelectorAll("[data-usort]").forEach(b => b.addEventListener("click", () => setState({ usort: b.dataset.usort })));
  $("#u-overview").addEventListener("click", e => {
    const row = e.target.closest("[data-ujump]"), card = row && $(`#upg-${row.dataset.ujump}`);
    if (!card) return;
    card.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    card.focus({ preventScroll: true });
    card.classList.remove("flash"); void card.offsetWidth; card.classList.add("flash");
  });
  $("#ai-mac").innerHTML = variants.map(v => `<option value="${esc(v.id)}">${esc(v.label)}</option>`).join("");
  $("#ai-quant").innerHTML = Object.entries(AI_QUANTS).map(([k, q]) => `<option value="${k}">${q.label}</option>`).join("");
  $("#ai-ctx").innerHTML = Object.entries(AI_CTX).map(([k, l]) => `<option value="${k}">${l}</option>`).join("");
  $("#ai-prompt").innerHTML = Object.entries(AI_PROMPT).map(([k, l]) => `<option value="${k}">${l}</option>`).join("");
  $("#ai-llm").innerHTML = [...(D.llm_models ?? [])].sort((a, b) => a.name.localeCompare(b.name)).map(m => `<option value="${esc(m.llm_id)}">${esc(m.name)}</option>`).join("");
  $("#ai-mac").addEventListener("change", e => setState({ aiv: e.target.value, air: "" }));
  $("#ai-ram").addEventListener("change", e => setState({ air: e.target.value }));
  $("#ai-quant").addEventListener("change", e => setState({ aiq: e.target.value }));
  $("#ai-ctx").addEventListener("change", e => setState({ aictx: e.target.value }));
  $("#ai-prompt").addEventListener("change", e => setState({ aip: e.target.value }));
  $("#ai-llm").addEventListener("change", e => setState({ ail: e.target.value }));
  $("#ai-scope").addEventListener("change", e => setState({ aiscope: e.target.value }));
}

async function init() {
  const saved = localStorage.getItem("theme");
  if (saved) document.documentElement.dataset.theme = saved;
  D = await fetch("data.json", { cache: "no-cache" }).then(r => r.json());
  buildModel();
  const [by, bm, bd] = D.built.split("-");
  $("#built").textContent = `Updated ${+bd} ${MONTHS[+bm - 1]} ${by}`;
  $("#tagline").textContent = `${D.models.length} models · ${variants.length} configurations · ${D.sources.length} sources`;
  $("#foot-built").textContent = `Built ${D.built} · ${D.sources.length} sources.`;
  readHash();
  wire();
  renderTakeaways();
  $("#c-takeaways").addEventListener("click", e => { const b = e.target.closest(".tk-show"); if (b) showTakeaway(b); });
  setView(RENDER[state.view] ? state.view : "find");
}
// A horizontally scrollable .table-wrap is the sticky container for its thead, so native sticky
// never fires against the page, and moving the real header from a scroll handler lags a frame.
// Instead a copy of the header row sits outside the wrapper, where native sticky works.
function pinTableHeads() {
  const hdr = document.querySelector("header.top"), root = document.documentElement;
  const pins = [];
  let raf = 0;
  const sync = p => {
    const real = p.wrap.querySelector(":scope > table > thead");
    p.dirty = false;
    if (!real || !p.wrap.offsetWidth) { p.table.replaceChildren(); return; }
    const head = real.cloneNode(true);
    const widths = [...real.querySelectorAll("th")].map(th => th.getBoundingClientRect().width);
    head.querySelectorAll("th").forEach((th, i) => { th.style.width = widths[i] + "px"; th.removeAttribute("id"); });
    p.table.style.width = p.wrap.querySelector(":scope > table").offsetWidth + "px";
    p.table.replaceChildren(head);
    p.clip.scrollLeft = p.wrap.scrollLeft;
  };
  const update = () => {
    raf = 0;
    const top = hdr.offsetHeight;
    root.style.setProperty("--pin-top", top + "px");
    for (const p of pins) {
      const real = p.wrap.querySelector(":scope > table > thead");
      const on = !!real && real.getBoundingClientRect().top < top && p.wrap.getBoundingClientRect().bottom > top + real.offsetHeight;
      if (on && p.dirty) sync(p);
      p.box.classList.toggle("on", on);
    }
  };
  const queue = () => { raf ||= requestAnimationFrame(update); };
  document.querySelectorAll(".table-wrap:not(#cmp-table)").forEach(wrap => {
    const host = document.createElement("div"), box = document.createElement("div");
    host.className = "thead-host";
    box.className = "thead-float"; box.setAttribute("aria-hidden", "true");
    box.innerHTML = '<div class="thead-clip"><table></table></div>';
    wrap.before(host); host.append(box, wrap);
    const p = { wrap, box, clip: box.firstChild, table: box.querySelector("table"), dirty: true };
    pins.push(p);
    // Sorting clicks land on the copy; hand them to the matching real header cell.
    box.addEventListener("click", e => {
      const th = e.target.closest("th"); if (!th) return;
      const i = [...th.parentNode.children].indexOf(th);
      wrap.querySelector(":scope > table > thead tr")?.children[i]?.click();
    });
    wrap.addEventListener("scroll", () => { p.clip.scrollLeft = wrap.scrollLeft; }, { passive: true });
    new MutationObserver(() => { p.dirty = true; queue(); }).observe(wrap, { childList: true, subtree: true });
  });
  const dirtyAll = () => { pins.forEach(p => { p.dirty = true; }); queue(); };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", dirtyAll);
  addEventListener("hashchange", dirtyAll);
  document.addEventListener("toggle", dirtyAll, true);
  queue();
}

pinTableHeads();
init().catch(err => {
  document.querySelector("main").innerHTML = `<div class="card">Could not load data.json (${esc(err.message)}). Serve the site over HTTP, e.g. <code>python -m http.server -d site</code>.</div>`;
  console.error(err);
});
