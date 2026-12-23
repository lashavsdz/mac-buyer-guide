import shutil
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import build  # noqa: E402

VALID = Path(__file__).parent / "fixtures" / "valid"


@pytest.fixture
def data(tmp_path):
    d = tmp_path / "data"
    shutil.copytree(VALID, d)
    return d


def run(d, tmp_path):
    return build.main(d, tmp_path / "out.json")


def append(d, name, line):
    with (d / f"{name}.csv").open("a") as f:
        f.write(line + "\n")


def test_valid_fixture_builds(data, tmp_path, capsys):
    assert run(data, tmp_path) == 0
    out = (tmp_path / "out.json").read_text()
    assert '"MacBookAir10,1"' in out
    assert '"value":2325.0' in out


@pytest.mark.parametrize("name,line,needle", [
    ("chip_bins", "m1-8c9g,m1,8,0,4,4,7,,fx-src", "disagrees"),
    ("chip_bins", "m1-9c7g,m1,9,0,4,4,7,,fx-src", "super+p+e"),
    ("benchmarks", "chip,m1-8c8g,gb6_multi,8000,tok/s,measured,fx-src,2026-12-11,", "unit"),
    ("benchmarks", "chip,m1-8c8g,made_up,1,points,measured,fx-src,,", "unknown metric"),
    ("benchmarks", "chip,m9-8c8g,gb6_multi,8000,points,measured,fx-src,,", "unknown chip"),
    ("variants", "mba13-2020,m1-8c7g,1.29,49.9,15,18,2,tb3,1,8,8;16,256,256;512,999,30,nope", "unknown source_id"),
    ("prices", "mba13-2020,m1-8c7g,8,256,used,500,400,2026-12-11,fx-src,", "price_low_usd"),
    ("models", "mbx13-2020,air,X,13.3,2020-11,,shipping,,,,,,,,,,,,,,,,,,,,,,fx-src", "bad model_id"),
    ("gotchas", "g2,m7,info,T,Text,fx-src", "unknown target"),
    ("images", "x,img/x.jpg,mba99-2020,Alt,cover,A,CC BY-SA 4.0,https://x.org,fx-src", "unknown model_id"),
    ("images", "y,img/y.jpg,mba13-2020,Alt,cover,A,All rights reserved,https://x.org,fx-src", "not CC0"),
    ("images", "z,img/z.jpg,mba13-2020,Alt,cover,A,CC0,https://x.org,fx-src", "already has an image"),
    ("images", "w,img/w.jpg,mba13-2020,Alt,cover,A,CC BY 4.0,,fx-src", "license_url is required"),
    ("chip_bins", "m1-8c9g,m1,8,0,4,4,9,,fx-src,16GB=153", "bandwidth_by_ram must look like"),
    ("chips", "m9,m9,base,M9,2030-01-01,true,,,,100,,,,,,,,fx-src,nope-src", "unknown bandwidth_source_id"),
    ("llm_models", "fx-moe,F,F MoE,30,,moe,,,,,fx-src", "needs params_active_b"),
    ("llm_quants", "nope-llm,gguf,Q4_K_M,4,,fx-src,", "unknown llm_id"),
    ("llm_quants", "fx-llm-8b,gguf,BF16,16,,fx-src,", "has no bit width"),
    ("llm_quants", "fx-llm-8b,gguf,Q2_K,3,,fx-src,3", "offload_gb must be above 0"),
    ("llm_agent_scores", "fx-llm-8b,Q8_0,50,43,57,45,55,example/x,2026-12-23,fx-src", "is not a GGUF file"),
    ("llm_agent_scores", "fx-llm-8b,Q4_K_S,50,51,57,45,55,example/x,2026-12-23,fx-src", "ci_low <= index"),
    ("llm_agent_scores", "fx-llm-8b,Q4_K_S,50,43,57,45,65,example/x,2026-12-23,fx-src", "mean of deepswe and tb21"),
    ("llm_speed", "m9-8c8g,fx-llm-8b,Q4_K_M,mlx,,,20,2026-12-11,fx-src,", "unknown chip_key"),
    ("llm_speed", "m1-8c8g,fx-llm-8b,Q8_0,mlx,,,,2026-12-11,fx-src,", "needs pp_tps or tg_tps"),
])
def test_rejects_bad_rows(data, tmp_path, capsys, name, line, needle):
    append(data, name, line)
    assert run(data, tmp_path) == 1
    assert needle in capsys.readouterr().out


def test_disagreeing_sources_warn(data, tmp_path, capsys):
    append(data, "benchmarks", "chip,m1-8c8g,gb6_single,3000,points,measured,fx-src,2026-12-11,")
    assert run(data, tmp_path) == 0
    assert "disagree" in capsys.readouterr().out


def test_measured_outranks_estimate(data, tmp_path):
    append(data, "benchmarks", "chip,m1-8c8g,gb6_metal,1000,points,estimate,fx-src,2026-12-11,")
    append(data, "benchmarks", "chip,m1-8c8g,gb6_metal,2000,points,measured,fx-src,2026-12-11,")
    append(data, "benchmarks", "chip,m1-8c7g,gb6_metal,500,points,estimate,fx-src,2026-12-11,")
    assert run(data, tmp_path) == 0
    import json
    scores = {(s["subject_id"], s["metric"]): s for s in json.loads((tmp_path / "out.json").read_text())["scores"]}
    assert scores[("m1-8c8g", "gb6_metal")]["value"] == 2000 and scores[("m1-8c8g", "gb6_metal")]["kind"] == "measured"
    assert scores[("m1-8c7g", "gb6_metal")]["value"] == 500 and scores[("m1-8c7g", "gb6_metal")]["kind"] == "estimate"


def test_stamp_assets_versions_and_is_idempotent(tmp_path):
    (tmp_path / "styles.css").write_text("a{}")
    (tmp_path / "app.js").write_text("x=1")
    (tmp_path / "index.html").write_text('<link href="styles.css"><script src="app.js?v=old"></script>')
    build.stamp_assets(tmp_path)
    first = (tmp_path / "index.html").read_text()
    assert "styles.css?v=" in first and "app.js?v=old" not in first
    build.stamp_assets(tmp_path)
    assert (tmp_path / "index.html").read_text() == first


def test_unused_source_warns(data, tmp_path, capsys):
    append(data, "sources", "fx-unused,Nobody,Unused page,https://example.com/unused,2026-12-11")
    assert run(data, tmp_path) == 0
    assert "source fx-unused is not used" in capsys.readouterr().out


def test_stale_prices_warn(data, tmp_path, capsys):
    append(data, "prices", "mba13-2020,m1-8c7g,8,256,refurb,500,500,2020-01-01,fx-src,")
    assert run(data, tmp_path) == 0
    out = capsys.readouterr().out
    assert "1 refurb prices are older than" in out and "oldest 2020-01-01" in out
