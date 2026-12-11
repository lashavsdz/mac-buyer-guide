"""Validate data/*.csv and emit site/data.json. Exit code 1 on any error.

Usage: python scripts/build.py [data_dir] [out_json]
"""
from __future__ import annotations

import csv
import json
import re
import statistics
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path
from typing import Annotated, Literal, Optional

from pydantic import AfterValidator, BaseModel, ValidationError, field_validator, model_validator

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "site" / "data.json"

DATE_RE = re.compile(r"^\d{4}-\d{2}(-\d{2})?$")
CHIP_ID_RE = re.compile(r"^(m[1-9]|a18)(-(pro|max|ultra))?$")
CHIP_KEY_RE = re.compile(r"^(?P<chip>(m[1-9]|a18)(-(pro|max|ultra))?)-(?P<cpu>\d+)c(?P<gpu>\d+)g$")
MODEL_ID_RE = re.compile(r"^(mba|mbp|neo)\d{2}-\d{4}(-\d{2})?$")

METRICS: dict[str, tuple[str, str]] = {
    "gb6_single": ("chip", "points"), "gb6_multi": ("chip", "points"), "gb6_metal": ("chip", "points"),
    "gb7_single": ("chip", "points"), "gb7_multi": ("chip", "points"), "gb7_metal": ("chip", "points"),
    "cb24_single": ("chip", "points"), "cb24_multi": ("chip", "points"), "cb24_gpu": ("chip", "points"),
    "blender_median": ("chip", "points"), "steel_nomad_light": ("chip", "points"),
    "llama_pp512": ("chip", "tok/s"), "llama_tg128": ("chip", "tok/s"),
    "sustained_pct": ("variant", "%"), "battery_web_h": ("variant", "h"), "battery_video_h": ("variant", "h"),
    "noise_load_db": ("variant", "dB(A)"), "power_load_w": ("variant", "W"),
}


def _blank_to_none(v):
    return None if isinstance(v, str) and v.strip() == "" else v


class Row(BaseModel):
    model_config = {"extra": "forbid", "str_strip_whitespace": True}

    @model_validator(mode="before")
    @classmethod
    def _blanks(cls, data):
        return {k: _blank_to_none(v) for k, v in data.items()} if isinstance(data, dict) else data


def _date(v: str) -> str:
    if not DATE_RE.match(v):
        raise ValueError(f"bad date {v!r}")
    return v


DateStr = Annotated[str, AfterValidator(_date)]


def _list_of_ints(v: Optional[str]) -> Optional[list[int]]:
    if v is None:
        return None
    return [int(x) for x in str(v).split(";") if x.strip()]


class Source(Row):
    source_id: str
    publisher: str
    title: str
    url: str
    accessed: Optional[DateStr] = None

    @field_validator("url")
    @classmethod
    def _url(cls, v):
        if not v.startswith(("http://", "https://")):
            raise ValueError("url must be http(s)")
        return v


class Chip(Row):
    chip_id: str
    family: str
    tier: Literal["base", "pro", "max", "ultra", "a"]
    name: str
    announced: DateStr
    in_laptops: bool
    process: Optional[str] = None
    transistors_bn: Optional[float] = None
    mem_type: Optional[str] = None
    mem_bandwidth_gbs: Optional[float] = None
    max_ram_gb: Optional[int] = None
    neural_tops: Optional[float] = None
    hw_raytracing: Optional[bool] = None
    mesh_shading: Optional[bool] = None
    av1_decode: Optional[bool] = None
    prores_engines: Optional[int] = None
    source_id: str

    @field_validator("chip_id")
    @classmethod
    def _id(cls, v):
        if not CHIP_ID_RE.match(v):
            raise ValueError(f"bad chip_id {v!r}")
        return v


class ChipBin(Row):
    chip_key: str
    chip_id: str
    cpu_cores: int
    cpu_super: int = 0
    cpu_p: int
    cpu_e: int
    gpu_cores: int
    source_id: str

    @model_validator(mode="after")
    def _consistent(self):
        m = CHIP_KEY_RE.match(self.chip_key)
        if not m:
            raise ValueError(f"bad chip_key {self.chip_key!r}")
        if m["chip"] != self.chip_id or int(m["cpu"]) != self.cpu_cores or int(m["gpu"]) != self.gpu_cores:
            raise ValueError(f"chip_key {self.chip_key} disagrees with chip_id/cores")
        if self.cpu_super + self.cpu_p + self.cpu_e != self.cpu_cores:
            raise ValueError(f"{self.chip_key}: super+p+e != cpu_cores")
        return self


class Model(Row):
    model_id: str
    line: Literal["air", "pro", "neo"]
    name: str
    size_in: float
    announced: DateStr
    discontinued: Optional[DateStr] = None
    status: Literal["shipping", "discontinued", "announced", "rumored"]
    model_identifiers: Optional[str] = None
    display_type: Optional[Literal["ips", "mini-led", "oled"]] = None
    display_res: Optional[str] = None
    ppi: Optional[int] = None
    sdr_nits: Optional[int] = None
    hdr_nits: Optional[int] = None
    promotion: Optional[bool] = None
    nano_texture_option: Optional[bool] = None
    notch: Optional[bool] = None
    webcam: Optional[str] = None
    colors: Optional[str] = None
    thickness_cm: Optional[float] = None
    wifi: Optional[str] = None
    bluetooth: Optional[str] = None
    hdmi: Optional[Literal["none", "2.0", "2.1"]] = None
    sd_slot: Optional[bool] = None
    magsafe: Optional[bool] = None
    touch_id: Optional[bool] = None
    has_fan: Optional[bool] = None
    last_macos: Optional[str] = None
    apple_intelligence: Optional[bool] = None
    source_id: str

    @field_validator("model_id")
    @classmethod
    def _id(cls, v):
        if not MODEL_ID_RE.match(v):
            raise ValueError(f"bad model_id {v!r}")
        return v


class Variant(Row):
    model_id: str
    chip_key: str
    weight_kg: Optional[float] = None
    battery_wh: Optional[float] = None
    rated_web_h: Optional[float] = None
    rated_video_h: Optional[float] = None
    tb_ports: Optional[int] = None
    tb_version: Optional[Literal["usb-c-10g", "tb3", "tb4", "tb5"]] = None
    max_ext_displays: Optional[int] = None
    base_ram_gb: int
    ram_options: Optional[str] = None
    base_ssd_gb: int
    ssd_options: Optional[str] = None
    launch_price_usd: Optional[int] = None
    adapter_w: Optional[int] = None
    source_id: str

    @model_validator(mode="after")
    def _opts(self):
        for base, opts in ((self.base_ram_gb, self.ram_options), (self.base_ssd_gb, self.ssd_options)):
            parsed = _list_of_ints(opts)
            if parsed and base not in parsed:
                raise ValueError(f"{self.model_id}/{self.chip_key}: base {base} not in options {opts}")
        return self


class Benchmark(Row):
    subject_type: Literal["chip", "variant"]
    subject_id: str
    metric: str
    value: float
    unit: str
    kind: Literal["measured", "estimate"]
    source_id: str
    retrieved: Optional[DateStr] = None
    note: Optional[str] = None

    @model_validator(mode="after")
    def _metric(self):
        if self.metric not in METRICS:
            raise ValueError(f"unknown metric {self.metric!r}")
        subj, unit = METRICS[self.metric]
        if subj != self.subject_type:
            raise ValueError(f"{self.metric} must have subject_type {subj}")
        if unit != self.unit:
            raise ValueError(f"{self.metric} unit must be {unit!r}, got {self.unit!r}")
        return self


class Price(Row):
    model_id: str
    chip_key: str
    ram_gb: Optional[int] = None
    ssd_gb: Optional[int] = None
    market: Literal["msrp", "refurb", "used"]
    price_low_usd: int
    price_high_usd: int
    observed: DateStr
    source_id: str
    note: Optional[str] = None

    @model_validator(mode="after")
    def _range(self):
        if self.price_low_usd > self.price_high_usd:
            raise ValueError("price_low_usd > price_high_usd")
        return self


class Gotcha(Row):
    gotcha_id: str
    applies_to: str
    severity: Literal["info", "warn", "major"]
    title: str
    text: str
    source_id: str


class Image(Row):
    image_id: str
    file: str
    applies_to: str
    alt: str
    fit: Literal["cover", "contain"]
    author: str
    license: str
    license_url: str | None = None
    source_id: str

    @field_validator("file")
    @classmethod
    def _file(cls, v):
        if not re.fullmatch(r"img/[a-z0-9-]+\.(jpg|png|webp)", v):
            raise ValueError("file must be img/<lowercase-name>.jpg|png|webp")
        return v

    @field_validator("license")
    @classmethod
    def _license(cls, v):
        # Open licences, or Apple's own product renders (Lasha's decision 2026-12-11, credited as such).
        if not re.fullmatch(r"CC0|Public domain|CC BY(-SA)? \d\.\d|© Apple Inc\.", v):
            raise ValueError(f"license {v!r} is not CC0, public domain, CC BY, CC BY-SA or © Apple Inc.")
        return v

    @model_validator(mode="after")
    def _license_url(self):
        if self.license != "© Apple Inc." and not self.license_url:
            raise ValueError("license_url is required for an open licence")
        return self


FILES: dict[str, type[Row]] = {
    "sources": Source, "chips": Chip, "chip_bins": ChipBin, "models": Model,
    "variants": Variant, "benchmarks": Benchmark, "prices": Price, "gotchas": Gotcha,
    "images": Image,
}


def load(data_dir: Path, name: str, cls: type[Row], errors: list[str]) -> list[Row]:
    path = data_dir / f"{name}.csv"
    rows = []
    with path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        expected = list(cls.model_fields)
        if reader.fieldnames != expected:
            errors.append(f"{name}.csv: header {reader.fieldnames} != {expected}")
            return rows
        for i, raw in enumerate(reader, start=2):
            try:
                rows.append(cls(**raw))
            except ValidationError as e:
                msgs = "; ".join(f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors())
                errors.append(f"{name}.csv:{i}: {msgs}")
    return rows


def check_unique(name: str, rows, key, errors):
    seen = set()
    for r in rows:
        k = key(r)
        if k in seen:
            errors.append(f"{name}: duplicate key {k}")
        seen.add(k)


def main(data_dir: Path = DATA, out: Path = OUT) -> int:
    errors: list[str] = []
    warnings: list[str] = []
    d = {name: load(data_dir, name, cls, errors) for name, cls in FILES.items()}

    check_unique("sources", d["sources"], lambda r: r.source_id, errors)
    check_unique("chips", d["chips"], lambda r: r.chip_id, errors)
    check_unique("chip_bins", d["chip_bins"], lambda r: r.chip_key, errors)
    check_unique("models", d["models"], lambda r: r.model_id, errors)
    check_unique("variants", d["variants"], lambda r: (r.model_id, r.chip_key), errors)
    check_unique("gotchas", d["gotchas"], lambda r: r.gotcha_id, errors)
    check_unique("images", d["images"], lambda r: r.image_id, errors)

    sources = {r.source_id for r in d["sources"]}
    chips = {r.chip_id for r in d["chips"]}
    bins = {r.chip_key for r in d["chip_bins"]}
    models = {r.model_id for r in d["models"]}
    variants = {f"{r.model_id}/{r.chip_key}" for r in d["variants"]}

    for name, rows in d.items():
        for r in rows:
            sid = getattr(r, "source_id", None)
            if name != "sources" and sid not in sources:
                errors.append(f"{name}: unknown source_id {sid!r}")
    for r in d["chip_bins"]:
        if r.chip_id not in chips:
            errors.append(f"chip_bins: unknown chip_id {r.chip_id}")
    for r in d["variants"]:
        if r.model_id not in models:
            errors.append(f"variants: unknown model_id {r.model_id}")
        if r.chip_key not in bins:
            errors.append(f"variants: unknown chip_key {r.chip_key}")
    for r in d["benchmarks"]:
        pool = bins if r.subject_type == "chip" else variants
        if r.subject_id not in pool:
            errors.append(f"benchmarks: unknown {r.subject_type} {r.subject_id} ({r.metric})")
    for r in d["prices"]:
        if f"{r.model_id}/{r.chip_key}" not in variants:
            errors.append(f"prices: unknown variant {r.model_id}/{r.chip_key}")
    for r in d["gotchas"]:
        if r.applies_to != "*":
            for t in r.applies_to.split(";"):
                if t not in models | chips | bins:
                    errors.append(f"gotchas {r.gotcha_id}: unknown target {t}")
    site = data_dir.parent / "site"
    pictured: set[str] = set()
    for r in d["images"]:
        for t in r.applies_to.split(";"):
            if t not in models:
                errors.append(f"images {r.image_id}: unknown model_id {t}")
            elif t in pictured:
                errors.append(f"images {r.image_id}: model {t} already has an image")
            pictured.add(t)
        if site.is_dir() and not (site / r.file).is_file():
            errors.append(f"images {r.image_id}: missing file site/{r.file}")
    for m in sorted(models - pictured):
        warnings.append(f"model {m} has no image")
    for m in models:
        if not any(v.model_id == m for v in d["variants"]):
            warnings.append(f"model {m} has no variants")

    # Several sources for one (subject, metric): flag spread > 10 % and publish the median.
    grouped = defaultdict(list)
    for r in d["benchmarks"]:
        grouped[(r.subject_id, r.metric)].append(r)
    consensus = []
    for (subj, metric), rs in grouped.items():
        vals = [r.value for r in rs]
        med = statistics.median(vals)
        if len(vals) > 1 and med and (max(vals) - min(vals)) / med > 0.10:
            warnings.append(f"{subj} {metric}: sources disagree >10% {sorted(vals)}")
        consensus.append({
            "subject_id": subj, "metric": metric, "value": med,
            "kind": "estimate" if all(r.kind == "estimate" for r in rs) else "measured",
            "sources": sorted({r.source_id for r in rs}),
        })

    for w in warnings:
        print(f"WARN  {w}")
    if errors:
        for e in errors:
            print(f"ERROR {e}")
        print(f"\n{len(errors)} error(s); site/data.json not written.")
        return 1

    payload = {
        "built": date.today().isoformat(),
        "metrics": {k: {"subject": s, "unit": u} for k, (s, u) in METRICS.items()},
        **{name: [r.model_dump(exclude_none=True) for r in rows] for name, rows in d.items()},
        "scores": consensus,
    }
    out.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    counts = ", ".join(f"{k}={len(v)}" for k, v in d.items())
    print(f"OK  {counts}  → {out} ({out.stat().st_size // 1024} KiB)")
    return 0


if __name__ == "__main__":
    args = sys.argv[1:]
    sys.exit(main(Path(args[0]) if args else DATA, Path(args[1]) if len(args) > 1 else OUT))
