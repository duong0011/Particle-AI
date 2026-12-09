"""Size ratios of fire, flash and spark layers, from saved recipes and their inspector reports.

    python3 -I knowledge/analysis/ratios.py evals/baselines/a-20261208 [--split dev]
    python3 -I knowledge/analysis/ratios.py --recipe public/recipes/fire-explosion.json --report .inspector/runs/<id>/report.json

Layers are picked by id words (fire/core/lobe/ball/puff/flame/petal; flash/halo/glow; spark/streak), so read the ids
in the output. Ratios use the layer's radial p95 (metres from the emitter, inspector `space.radial_m.p95`):
  puff/p95   mean startSize x peak of sizeCurve, over the fire layer's radial p95 (how much the puffs overlap)
  flash/fire flash diameter on its first frame (max startSize x first sizeCurve key) over 2 x the largest fire p95
  spark/p95  streak length (mean startSize x lengthScale) over the spark layer's radial p95
Descriptive only: these are not measured on screen (texture, blend and camera act later).
"""
import json, sys
from pathlib import Path

FIRE = ("fire", "core", "lobe", "ball", "puff", "flame", "petal")
FLASH = ("flash", "halo", "glow")
SPARK = ("spark", "streak")


def peak(e):
    return max(v for _, v in e["sizeCurve"])


def ratios(recipe, report):
    p95 = {x["id"]: x["space"]["radial_m"]["p95"] for x in report["emitters"]}
    em = recipe["emitters"]
    fire = [e for e in em if any(k in e["id"] for k in FIRE) and not any(k in e["id"] for k in SPARK + ("smoke",))
            and e["render"]["mode"] == "billboard" and p95.get(e["id"], 0) > 0]
    flash = [e for e in em if any(k in e["id"] for k in FLASH)]
    spark = [e for e in em if any(k in e["id"] for k in SPARK) and p95.get(e["id"], 0) > 0]
    out = {}
    for f in fire[:2]:
        d = sum(f["startSize"]) / 2 * peak(f)
        out[f"puff/p95 {f['id']} ({f['render']['blend']})"] = round(d / p95[f["id"]], 2)
    if flash and fire:
        fl = flash[0]
        out[f"flash/fire {fl['id']}"] = round(fl["startSize"][1] * fl["sizeCurve"][0][1] / (2 * max(p95[f["id"]] for f in fire)), 2)
    for s in spark[:1]:
        out[f"spark/p95 {s['id']}"] = round(sum(s["startSize"]) / 2 * (s["render"].get("lengthScale") or 1) / p95[s["id"]], 2)
    return out


def main(argv):
    if argv[:1] == ["--recipe"]:
        r = json.loads(Path(argv[1]).read_text()); rep = json.loads(Path(argv[3]).read_text())
        print(json.dumps(ratios(r, rep), indent=1)); return
    base = Path(argv[0]); split = argv[argv.index("--split") + 1] if "--split" in argv else None
    scores = {r["run"]: r for r in json.loads((base / "scores.json").read_text())["runs"]}
    print("| run | weighted | hierarchy | ratios |\n|---|---:|---:|---|")
    for d in sorted((base / "runs").iterdir()):
        s = scores.get(d.name)
        if not s or (split and s["split"] != split):
            continue
        rr = ratios(json.loads((d / "recipe.json").read_text()), json.loads((d / "inspector-report.json").read_text()))
        print(f"| {d.name} | {s['weighted']:.2f} | {s['scores']['hierarchy']} | " + "; ".join(f"{k} {v}" for k, v in rr.items()) + " |")


main(sys.argv[1:])
