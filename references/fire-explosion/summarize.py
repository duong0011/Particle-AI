# Summarize a Playable Studio library VFX reading (systems list) as a markdown table of layers.
import json, sys
def mm(c):
    if not c: return "-"
    m = c.get("m"); s = c.get("s"); n = c.get("n")
    if m == 0: return f"{s:g}"
    if m == 3: return f"{min(n,s):g}–{max(n,s):g}"
    if m == 1: return f"{s:g}×curve"
    return f"{n:g}–{s:g} (curves)"
def hexc(k): return "#%02X%02X%02X" % tuple(round(max(0,min(1,x))*255) for x in k[1:4])
def grad(col):
    if not col or not col.get("g"): return "-"
    g = col["g"]
    cs = " ".join(f"{k[0]:.2f}:{hexc(k)}" for k in g["c"])
    a = " ".join(f"{k[0]:.2f}:{k[1]:.2f}" for k in g["a"])
    return f"{cs} / α {a}"
SH = {0: "sphere", 1: "sphere-shell", 2: "hemisphere", 4: "cone", 5: "box", 10: "circle", 12: "cone-volume", 13: "circle-edge", 17: "rect"}
RM = {0: "billboard", 1: "stretched", 2: "horizontal", 3: "vertical", 4: "mesh"}
d = json.load(open(sys.argv[1]))
print("| layer | delay s | life s | speed | size | emission | shape | render | material | colour over life |")
print("|---|---|---|---|---|---|---|---|---|---|")
for s in d["systems"]:
    e = s.get("emission") or {}
    parts = []
    for b in e.get("bursts") or []:
        parts.append(f"burst {mm(b.get('count'))} @{b.get('time',0):g}s")
    r = mm(e.get("rate"))
    if r not in ("0", "-"): parts.append(f"rate {r}/s")
    sh = s.get("shape") or {}
    shape = SH.get(sh.get("type"), sh.get("type")) if sh.get("enabled") else "point"
    mat = (s.get("material") or {}).get("name", "-")
    print(f"| {s['name']} | {mm(s.get('delay'))} | {mm(s.get('lifetime'))} | {mm(s.get('speed'))} | {mm(s.get('size'))} | {', '.join(parts) or '-'} | {shape} | {RM.get(s.get('renderMode'), s.get('renderMode'))} | {mat} | {grad(s.get('colorOverLifetime'))} |")
