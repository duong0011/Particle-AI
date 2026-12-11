// Model-log dashboard: a small read-only server, separate from the dev server, that shows every model call logged by
// exec.ts (.model-log/): what prompt went out, the settings, and Codex's events as they arrive, with the time each one
// took, so a slow call shows where the time goes. Run: npm run models  (MODEL_LOG_PORT, default 5190).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { MODEL_LOG, type CallRecord } from "./exec";

const ROOT = resolve(import.meta.dirname, "../..");
const PORT = Number(process.env.MODEL_LOG_PORT ?? 5190);
const ID = /^[0-9]{8}-[0-9]{6}-[0-9]{3}-[a-z0-9]+$/;

const read = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : "");
const alive = (pid: number) => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};

type Ev = { t: number; e: { type?: string; item?: { type?: string; text?: string; command?: string } } };
const events = (id: string): Ev[] =>
    read(join(MODEL_LOG, id, "events.jsonl"))
        .split("\n")
        .filter((l) => l.trim())
        .flatMap((l) => {
            try {
                return [JSON.parse(l) as Ev];
            } catch {
                return [];
            }
        });

const mtime = (f: string) => (existsSync(f) ? statSync(f).mtimeMs : 0);

function summary(id: string) {
    const call = JSON.parse(read(join(MODEL_LOG, id, "call.json"))) as CallRecord;
    const running = call.status === "running";
    const ev = running ? events(id) : [];
    const last = ev.at(-1);
    // A call still marked running whose caller is gone will never finish: the caller was stopped or restarted before
    // the codex process closed, so nothing is left to write its end. Its clock stops at the last sign of life (the last
    // write to its log), which is when it was last known to be alive, not the exact moment it died.
    const orphaned = running && !alive(call.pid);
    const lastWrite = Math.max(mtime(join(MODEL_LOG, id, "events.jsonl")), mtime(join(MODEL_LOG, id, "stderr.log")));
    return {
        ...call,
        orphaned,
        /** For an orphaned call: whether its codex process is still running with nobody reading it (null: not recorded). */
        codexAlive: orphaned && call.codexPid != null ? alive(call.codexPid) : null,
        lastSeenMs: orphaned ? Math.max(last?.t ?? 0, lastWrite - Date.parse(call.startedAt)) : null,
        last: last ? { t: last.t, type: last.e.item?.type ?? last.e.type } : null,
    };
}

function list() {
    if (!existsSync(MODEL_LOG)) return [];
    return readdirSync(MODEL_LOG)
        .filter((d) => ID.test(d) && existsSync(join(MODEL_LOG, d, "call.json")))
        .sort()
        .reverse()
        .slice(0, 300)
        .flatMap((d) => {
            try {
                return [summary(d)];
            } catch {
                return [];
            }
        });
}

const send = (res: import("node:http").ServerResponse, status: number, body: string | Buffer, type = "application/json; charset=utf-8") => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
    res.end(body);
};

createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (req.method !== "GET") return send(res, 405, "{}");
    if (url.pathname === "/") return send(res, 200, PAGE, "text/html; charset=utf-8");
    if (url.pathname === "/api/calls") return send(res, 200, JSON.stringify(list()));
    const m = url.pathname.match(/^\/api\/calls\/([^/]+)$/);
    if (m && ID.test(m[1]) && existsSync(join(MODEL_LOG, m[1], "call.json"))) {
        const id = m[1];
        return send(res, 200, JSON.stringify({ call: summary(id), prompt: read(join(MODEL_LOG, id, "prompt.md")), events: events(id), stderr: read(join(MODEL_LOG, id, "stderr.log")), response: read(join(MODEL_LOG, id, "response.txt")) }));
    }
    if (url.pathname === "/api/image") {
        // Only pictures inside the repo (layer shots, references): what calls attach with -i.
        const p = resolve(url.searchParams.get("p") ?? "");
        const type = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" }[extname(p).toLowerCase()];
        if (type && p.startsWith(ROOT + sep) && existsSync(p) && statSync(p).isFile()) return send(res, 200, readFileSync(p), type);
        return send(res, 404, "{}");
    }
    send(res, 404, "{}");
}).listen(PORT, "127.0.0.1", () => console.log(`model log: http://127.0.0.1:${PORT}  (reading ${MODEL_LOG})`));

const PAGE = /* html */ `<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><title>Model log</title>
<style>
:root { color-scheme: dark; --bg:#15171b; --panel:#1d2025; --line:#2c3036; --text:#d9dde3; --dim:#8b929c; --acc:#6aa9ff; --ok:#5fc48a; --bad:#ef6b6b; --warn:#e7b45a; }
* { box-sizing: border-box; }
body { margin:0; font:13px/1.45 -apple-system, system-ui, sans-serif; background:var(--bg); color:var(--text); display:grid; grid-template-columns: 380px 1fr; height:100vh; }
#list { border-right:1px solid var(--line); overflow:auto; }
#list h1 { font-size:13px; margin:0; padding:10px 12px; border-bottom:1px solid var(--line); position:sticky; top:0; background:var(--bg); display:flex; justify-content:space-between; }
.row { padding:8px 12px; border-bottom:1px solid var(--line); cursor:pointer; }
.row:hover { background:var(--panel); } .row.sel { background:#232a35; }
.row .a { display:flex; justify-content:space-between; gap:8px; }
.label { font-family:ui-monospace, Menlo, monospace; font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.dim { color:var(--dim); font-size:12px; }
.st { font-size:11px; padding:1px 6px; border-radius:8px; white-space:nowrap; }
.st.running { background:#24406b; color:#bcd6ff; } .st.done { background:#1f3d2b; color:var(--ok); } .st.failed,.st.timeout,.st.orphaned { background:#4a2323; color:var(--bad); }
#detail { overflow:auto; padding:14px 18px; }
.stats { display:flex; flex-wrap:wrap; gap:8px; margin:8px 0 14px; }
.stat { background:var(--panel); border:1px solid var(--line); border-radius:6px; padding:6px 10px; }
.stat b { display:block; font-size:15px; }
h2 { font-size:13px; margin:18px 0 6px; color:var(--dim); text-transform:uppercase; letter-spacing:.04em; }
pre { background:var(--panel); border:1px solid var(--line); border-radius:6px; padding:10px; white-space:pre-wrap; word-break:break-word; font:12px/1.45 ui-monospace, Menlo, monospace; max-height:420px; overflow:auto; margin:0; }
.ev { display:grid; grid-template-columns: 64px 64px 130px 1fr; gap:8px; padding:4px 0; border-bottom:1px solid var(--line); align-items:start; }
.ev .t { font-family:ui-monospace, Menlo, monospace; color:var(--dim); text-align:right; }
.ev .gap { font-family:ui-monospace, Menlo, monospace; text-align:right; }
.gap.slow { color:var(--warn); font-weight:600; } .gap.vslow { color:var(--bad); font-weight:700; }
.ev .ty { font-family:ui-monospace, Menlo, monospace; font-size:12px; color:var(--acc); }
.ev .body { white-space:pre-wrap; word-break:break-word; font-size:12px; }
.ev details summary { cursor:pointer; color:var(--dim); }
.imgs img { max-height:120px; margin:0 6px 6px 0; border:1px solid var(--line); border-radius:4px; }
.empty { color:var(--dim); padding:40px; }
</style></head><body>
<div id="list"><h1><span>Model calls</span><span class="dim" id="count"></span></h1><div id="rows"></div></div>
<div id="detail"><div class="empty">Pick a model call on the left. The list updates every second.</div></div>
<script>
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" })[c]);
const sec = (ms) => ms == null ? "" : (ms / 1000).toFixed(1) + "s";
let sel = location.hash.slice(1) || null, calls = [];
const state = (c) => c.orphaned ? "dead" : c.status;
const stCls = (c) => c.orphaned ? "orphaned" : c.status;
const live = (c) => c.status === "running" && !c.orphaned;
const elapsed = (c) => c.orphaned ? c.lastSeenMs : c.status === "running" ? Date.now() - Date.parse(c.startedAt) : c.ms;
const codexText = (c) => c.codexAlive == null ? "" : c.codexAlive ? " · codex still running (pid " + c.codexPid + ")" : " · codex has exited";
const deadText = (c) => "calling process (pid " + c.pid + ") has exited" + codexText(c) + (c.last ? " · last event: " + c.last.type + " at " + sec(c.last.t) : "");
const usageText = (u) => u ? \`in \${u.input_tokens ?? "?"} (cached \${u.cached_input_tokens ?? 0}) · out \${u.output_tokens ?? "?"}\` : "";

function renderList() {
  $("#count").textContent = calls.length + " calls";
  $("#rows").innerHTML = calls.map((c) => \`<div class="row \${c.id === sel ? "sel" : ""}" data-id="\${c.id}">
    <div class="a"><span class="label" title="\${esc(c.label)}">\${esc(c.label)}</span><span class="st \${stCls(c)}">\${state(c)} \${sec(elapsed(c))}</span></div>
    <div class="dim">\${new Date(c.startedAt).toLocaleTimeString()} · \${esc(c.model)} (\${esc(c.reasoningEffort)}) · \${(c.promptChars/1000).toFixed(1)}k chars\${c.images.length ? " · " + c.images.length + " images" : ""}</div>
    <div class="dim">\${c.orphaned ? esc(deadText(c)) : live(c) && c.last ? "now: " + esc(c.last.type) + " · silent " + sec(elapsed(c) - c.last.t) : esc(usageText(c.usage))}</div>
  </div>\`).join("");
}
$("#rows").addEventListener("click", (e) => { const r = e.target.closest(".row"); if (r) { sel = r.dataset.id; location.hash = sel; renderList(); loadDetail(true); } });

function evRow(x, prevT) {
  const e = x.e, it = e.item ?? {}, gap = x.t - prevT;
  const ty = it.type ? (e.type.replace("item.", "") + " " + it.type) : e.type;
  let body = "";
  if (it.type === "command_execution") {
    body = "<code>" + esc(it.command) + "</code>" + (it.exit_code != null ? " → exit " + it.exit_code : "");
    if (e.type === "item.completed" && it.aggregated_output) body += \`<details><summary>output (\${it.aggregated_output.length} chars)</summary><pre>\${esc(it.aggregated_output)}</pre></details>\`;
  } else if (it.text) body = esc(it.text);
  else if (e.type === "turn.completed") body = esc(usageText(e.usage));
  else if (e.type === "turn.failed" || e.type === "error") body = esc(JSON.stringify(e.error ?? e.message ?? e));
  else if (it.type) body = \`<details><summary>\${esc(it.type)}</summary><pre>\${esc(JSON.stringify(it, null, 1))}</pre></details>\`;
  else if (e.text) body = esc(e.text);
  const cls = gap > 30000 ? "vslow" : gap > 8000 ? "slow" : "";
  return \`<div class="ev"><span class="t">\${sec(x.t)}</span><span class="gap \${cls}">+\${sec(gap)}</span><span class="ty">\${esc(ty)}</span><span class="body">\${body}</span></div>\`;
}

function stats(d) {
  const c = d.call, ev = d.events;
  const first = ev.find((x) => x.e.type === "item.started" || x.e.type === "item.completed");
  const starts = {}; let cmdMs = 0, cmds = 0, reasoning = 0;
  for (const x of ev) {
    const it = x.e.item; if (!it) continue;
    if (it.type === "command_execution" && x.e.type === "item.started") starts[it.id] = x.t;
    if (it.type === "command_execution" && x.e.type === "item.completed") { cmds++; if (starts[it.id] != null) cmdMs += x.t - starts[it.id]; }
    if (it.type === "reasoning" && x.e.type === "item.completed") reasoning++;
  }
  let longest = 0, prev = 0; for (const x of ev) { longest = Math.max(longest, x.t - prev); prev = x.t; }
  if (live(c)) longest = Math.max(longest, elapsed(c) - prev);
  const s = [
    ["Status", state(c)], ["Total time", sec(elapsed(c))], ["To first item", first ? sec(first.t) : "—"],
    ["Longest silence", sec(longest)], ["Shell commands", cmds + " (" + sec(cmdMs) + ")"], ["Reasoning items", reasoning],
    ["Prompt", c.promptChars.toLocaleString() + " chars ≈ " + Math.round(c.promptChars/4).toLocaleString() + " tok"], ["Attached images", c.images.length],
    ["Tokens", usageText(c.usage) || "—"],
  ];
  return '<div class="stats">' + s.map(([k, v]) => \`<div class="stat"><span class="dim">\${k}</span><b>\${esc(v)}</b></div>\`).join("") + "</div>";
}

let lastKey = "";
async function loadDetail(force) {
  if (!sel) return;
  const r = await fetch("/api/calls/" + sel); if (!r.ok) { $("#detail").innerHTML = '<div class="empty">Not found.</div>'; return; }
  const d = await r.json();
  const key = d.call.status + d.events.length + d.stderr.length;
  if (!force && key === lastKey && !live(d.call)) return;
  const keepScroll = !force && $("#detail").scrollTop;
  const openDetails = new Set([...document.querySelectorAll("#detail details[open]")].map((x) => x.dataset.k));
  lastKey = key;
  const c = d.call; let prev = 0;
  $("#detail").innerHTML = \`
    <div class="label" style="font-size:14px">\${esc(c.label)}</div>
    <div class="dim">\${esc(c.id)} · caller pid \${c.pid}\${c.codexPid ? " · codex pid " + c.codexPid : ""} · \${esc(c.model)} · effort \${esc(c.reasoningEffort)} · sandbox \${esc(c.sandbox)} · started \${new Date(c.startedAt).toLocaleString()}</div>
    \${stats(d)}
    <h2>Events (\${d.events.length})</h2>
    <div class="ev dim"><span class="t">at</span><span class="gap">wait</span><span>type</span><span>content</span></div>
    \${d.events.filter((x) => x.e.type !== "item.updated").map((x) => { const h = evRow(x, prev); prev = x.t; return h; }).join("")}
    \${c.orphaned ? \`<div class="ev"><span class="t">\${sec(elapsed(c))}</span><span class="gap"></span><span class="ty" style="color:var(--bad)">dead</span><span class="body">\${esc(deadText(c))}. This call will never answer: send the prompt again if you need the result. The time stops at the last log write, not at the exact moment it died.</span></div>\` : ""}
    \${live(c) ? \`<div class="ev"><span class="t">\${sec(elapsed(c))}</span><span class="gap \${elapsed(c) - prev > 8000 ? "slow" : ""}">+\${sec(elapsed(c) - prev)}</span><span class="ty">…</span><span class="body dim">waiting for the model</span></div>\` : ""}
    \${d.response ? "<h2>Answer</h2><pre>" + esc(d.response) + "</pre>" : ""}
    <h2>Prompt sent (\${c.promptChars} chars)</h2><pre>\${esc(d.prompt)}</pre>
    \${c.images.length ? '<h2>Attached images</h2><div class="imgs">' + c.images.map((p) => \`<a href="/api/image?p=\${encodeURIComponent(p)}" target="_blank" title="\${esc(p)}"><img src="/api/image?p=\${encodeURIComponent(p)}" alt="\${esc(p)}"></a>\`).join("") + "</div>" : ""}
    \${d.stderr.trim() ? "<h2>stderr</h2><pre>" + esc(d.stderr) + "</pre>" : ""}
    <h2>Command</h2><pre>codex \${esc(c.argv.join(" "))}</pre>\`;
  document.querySelectorAll("#detail details").forEach((x, i) => { x.dataset.k = i; if (openDetails.has(String(i))) x.open = true; });
  if (keepScroll) $("#detail").scrollTop = keepScroll;
}

async function tick() {
  try { calls = await (await fetch("/api/calls")).json(); renderList(); if (sel) await loadDetail(false); } catch {}
  setTimeout(tick, 1000);
}
window.addEventListener("hashchange", () => { sel = location.hash.slice(1) || null; renderList(); loadDetail(true); });
tick(); if (sel) loadDetail(true);
</script></body></html>`;
