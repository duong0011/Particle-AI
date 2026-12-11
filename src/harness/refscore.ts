// Parameter score of recipes against a reference target (references/<name>/target.json):
//   npm run refscore -- --ref references/real-fire/target.json <name|path.json|turn dir> [...] [--json]
// A name is public/recipes/<name>.json; a directory is a run or playground turn directory holding recipe.json.
// Each target layer is a role matched by emitter id keywords, in the target's order (an emitter takes the first role
// it matches). When several emitters match a role, the one passing the most checks is scored. A role marked absent
// passes when no emitter matches it. Static: reads the recipe only, no engine.
import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkRecipe, type EmitterRecipe, type ParticleRecipe } from "../recipe";
import { ROOT } from "./run";

type Range = [number, number];
interface Checks {
    loop?: boolean;
    prewarm?: boolean;
    billboard?: boolean;
    additive?: boolean;
    sizeMid?: Range;
    lifeMid?: Range;
    speedMid?: Range;
    speedMax?: Range;
    perSec?: Range;
    aliveMid?: Range;
    opacityKeys?: Range;
    spin?: boolean;
    startRotation?: boolean;
    offsetY?: Range;
    radius?: Range;
    behindFire?: boolean;
}
interface TargetLayer {
    role: string;
    keywords: string[];
    absent?: boolean;
    why?: string;
    checks?: Checks;
}
export interface Target {
    schema: "reference-target/1";
    reference: string;
    effect: { loops?: boolean };
    layers: TargetLayer[];
}

export interface CheckResult {
    check: string;
    pass: boolean;
    value: string;
    want: string;
}
export interface RoleResult {
    role: string;
    emitter: string | null;
    /** Other emitters that matched the role and were not scored. */
    others: string[];
    results: CheckResult[];
}
export interface Score {
    passed: number;
    total: number;
    effect: CheckResult[];
    roles: RoleResult[];
    unmatched: string[];
}

const mid = (r: [number, number]) => (r[0] + r[1]) / 2;
const r3 = (x: number) => String(Math.round(x * 1000) / 1000);
const inRange = (x: number, [lo, hi]: Range) => x >= lo - 1e-9 && x <= hi + 1e-9;

/** Particles born per second on average: rate, plus each burst spread over its cycle. */
function perSec(r: ParticleRecipe, e: EmitterRecipe): number {
    const cycle = e.durationSec ?? r.durationSec;
    const burst = e.burst ? mid(e.burst.count) : 0;
    return (e.ratePerSec ?? 0) + (cycle > 0 ? burst / cycle : 0);
}

const sortOf = (e: EmitterRecipe) => e.render.sortOrder ?? 0;

function checkEmitter(r: ParticleRecipe, e: EmitterRecipe, c: Checks): CheckResult[] {
    const out: CheckResult[] = [];
    const num = (check: string, value: number, want: Range | undefined) => {
        if (want) out.push({ check, pass: inRange(value, want), value: r3(value), want: `${want[0]}–${want[1]}` });
    };
    const flag = (check: string, value: boolean, want: boolean | undefined, shown: string) => {
        if (want !== undefined) out.push({ check, pass: value === want, value: shown, want: String(want) });
    };
    flag("loop", e.loop === true, c.loop, String(e.loop ?? false));
    flag("prewarm", e.prewarm === true, c.prewarm, String(e.prewarm ?? false));
    flag("billboard", e.render.mode === "billboard", c.billboard, e.render.mode);
    flag("additive", e.render.blend === "additive", c.additive, e.render.blend);
    num("sizeMid", mid(e.startSize) * Math.max(...e.sizeCurve.map((k) => k[1])), c.sizeMid);
    num("lifeMid", mid(e.lifetimeSec), c.lifeMid);
    num("speedMid", mid(e.speedMps), c.speedMid);
    num("speedMax", e.speedMps[1], c.speedMax);
    num("perSec", perSec(r, e), c.perSec);
    num("aliveMid", perSec(r, e) * mid(e.lifetimeSec), c.aliveMid);
    num("opacityKeys", e.opacityCurve.length, c.opacityKeys);
    const spin = e.angularVelocityDeg ? Math.max(Math.abs(e.angularVelocityDeg[0]), Math.abs(e.angularVelocityDeg[1])) : 0;
    flag("spin", spin >= 90, c.spin, e.angularVelocityDeg ? `${e.angularVelocityDeg[0]}..${e.angularVelocityDeg[1]}°/s` : "none");
    const rot = e.startRotationDeg ? e.startRotationDeg[1] - e.startRotationDeg[0] : 0;
    flag("startRotation", rot >= 10, c.startRotation, e.startRotationDeg ? `${e.startRotationDeg[0]}..${e.startRotationDeg[1]}°` : "none");
    num("offsetY", e.shape.offsetM?.[1] ?? 0, c.offsetY);
    num("radius", e.shape.radius, c.radius);
    return out;
}

/** Scores one recipe against a target. */
export function scoreRecipe(r: ParticleRecipe, target: Target): Score {
    const roleOf = new Map<string, string>();
    for (const e of r.emitters) {
        const id = e.id.toLowerCase();
        const layer = target.layers.find((l) => l.keywords.some((k) => id.includes(k)));
        if (layer) roleOf.set(e.id, layer.role);
    }
    const effect: CheckResult[] = [];
    if (target.effect.loops !== undefined) {
        const looping = r.emitters.filter((e) => e.loop).length;
        effect.push({ check: "every emitter loops", pass: (looping === r.emitters.length) === target.effect.loops, value: `${looping}/${r.emitters.length}`, want: String(target.effect.loops) });
    }
    const flames = r.emitters.filter((e) => roleOf.get(e.id) === "flame");
    const roles: RoleResult[] = target.layers.map((layer) => {
        const matched = r.emitters.filter((e) => roleOf.get(e.id) === layer.role);
        if (layer.absent) {
            return {
                role: layer.role,
                emitter: matched[0]?.id ?? null,
                others: matched.slice(1).map((e) => e.id),
                results: [{ check: "absent", pass: matched.length === 0, value: matched.length ? matched.map((e) => e.id).join(", ") : "none", want: layer.why ?? "no such layer" }],
            };
        }
        const scored = matched.map((e) => {
            const results = checkEmitter(r, e, layer.checks ?? {});
            if (layer.checks?.behindFire) {
                const index = r.emitters.indexOf(e);
                const behind = flames.length > 0 && flames.every((f) => sortOf(e) < sortOf(f) || (sortOf(e) === sortOf(f) && index < r.emitters.indexOf(f)));
                results.push({ check: "behindFire", pass: behind, value: `sortOrder ${sortOf(e)} vs flame ${flames.map(sortOf).join(",") || "none"}`, want: "drawn under the flame" });
            }
            return { e, results };
        });
        scored.sort((a, b) => b.results.filter((x) => x.pass).length - a.results.filter((x) => x.pass).length);
        const best = scored[0];
        // A missing layer fails every one of its checks.
        const missing = Object.keys(layer.checks ?? {}).map((check) => ({ check, pass: false, value: "no emitter", want: `an emitter id with ${layer.keywords.join(" | ")}` }));
        return {
            role: layer.role,
            emitter: best?.e.id ?? null,
            others: scored.slice(1).map((s) => s.e.id),
            results: best ? best.results : missing,
        };
    });
    const all = [...effect, ...roles.flatMap((x) => x.results)];
    return {
        passed: all.filter((x) => x.pass).length,
        total: all.length,
        effect,
        roles,
        unmatched: r.emitters.filter((e) => !roleOf.has(e.id)).map((e) => e.id),
    };
}

function recipePath(arg: string): string {
    const path = isAbsolute(arg) ? arg : resolve(process.cwd(), arg);
    if (existsSync(path) && statSync(path).isDirectory()) return join(path, "recipe.json");
    if (arg.endsWith(".json")) return path;
    return join(ROOT, "public", "recipes", `${arg}.json`);
}

function main(): number {
    const args = process.argv.slice(2);
    const at = args.indexOf("--ref");
    const ref = at >= 0 ? args[at + 1] : undefined;
    const asJson = args.includes("--json");
    const names = args.filter((a, i) => i !== at && i !== at + 1 && a !== "--json");
    if (!ref || !names.length) {
        console.error("usage: npm run refscore -- --ref <target.json> <name|path.json|turn dir> [...] [--json]");
        return 2;
    }
    const target = JSON.parse(readFileSync(resolve(process.cwd(), ref), "utf8")) as Target;
    const rows: { recipe: string; score: Score }[] = [];
    for (const name of names) {
        const path = recipePath(name);
        const recipe = JSON.parse(readFileSync(path, "utf8")) as ParticleRecipe;
        const errors = checkRecipe(recipe);
        if (errors.length) throw new Error(`${relative(ROOT, path)} is not a valid recipe: ${errors[0].path}: ${errors[0].message}`);
        rows.push({ recipe: relative(ROOT, path), score: scoreRecipe(recipe, target) });
    }
    if (asJson) {
        console.log(JSON.stringify(rows, null, 2));
        return 0;
    }
    for (const { recipe, score } of rows) {
        console.log(`${recipe}: ${score.passed}/${score.total} checks pass`);
        for (const c of score.effect) console.log(`  effect  ${c.pass ? "ok  " : "FAIL"} ${c.check}: ${c.value} (want ${c.want})`);
        for (const role of score.roles) {
            const head = role.emitter ? `${role.role} ← ${role.emitter}${role.others.length ? ` (also ${role.others.join(", ")})` : ""}` : `${role.role} ← none`;
            const failed = role.results.filter((x) => !x.pass);
            console.log(`  ${head}: ${role.results.length - failed.length}/${role.results.length}`);
            if (role.emitter === null && failed.length) console.log(`    FAIL ${failed.length} checks: no emitter (want ${failed[0].want})`);
            else for (const c of failed) console.log(`    FAIL ${c.check}: ${c.value} (want ${c.want})`);
        }
        if (score.unmatched.length) console.log(`  not matched to a role: ${score.unmatched.join(", ")}`);
    }
    return 0;
}

// Run as a command, not when a test imports scoreRecipe.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        process.exitCode = main();
    } catch (e) {
        console.error((e as Error).message);
        process.exitCode = 1;
    }
}
