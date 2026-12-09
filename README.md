# Particle AI

Khung preview để xem và review particle recipe (JSON trung lập, không phụ thuộc engine). Recipe đi qua một
**renderer adapter**. Hiện có một adapter: `babylon-unity` (Babylon.js + engine particle kiểu Unity chép từ
`babylon-PS-test`). Sau này thêm cách render khác mà không phải đổi recipe hay trang preview.

## Chạy

```bash
npm install
```

```bash
npm run dev
```

Mở `http://localhost:5173/?recipe=fire-explosion`. Kéo chuột để xoay, lăn chuột để zoom. Hiệu ứng tự phát lại.

- `?recipe=<tên>` → `public/recipes/<tên>.json`
- `?renderer=<id>` → renderer trong `src/renderers/index.ts` (mặc định `babylon-unity`)
- `?t=<giây>[&camera=radius,x,y,z]` → **chế độ đóng băng**: bước 1/60 s, `Math.random` có seed giống hệt capture của
  inspector, vẽ đúng frame `t` rồi dừng. Cùng recipe, `t`, camera, kích thước → cùng một ảnh, và trong ảnh đúng là các
  hạt inspector ghi ở bước đó. Không có `camera=` thì camera fit theo hạt của 0–2 s đầu (từ capture). Kết quả ở
  `preview.still` (số bước, camera, số hạt từng emitter).
- `?grid=0|1` → sàn grid trên mặt XZ ở y = 0 (ô nhỏ 0,25 m, ô lớn 1 m, trục X đỏ, trục Z xanh; `PREVIEW_GRID` trong
  `src/renderers/preview-settings.ts`). Mặc định bật ở preview đang chạy, tắt ở chế độ đóng băng để ảnh review giữ đúng
  điều kiện D11.
- Console: `preview.effect.stats()`, `preview.effect.issues`, `preview.host.camera()`, `preview.host.setGrid(false)`

Recipe lỗi thì trang chỉ liệt kê lỗi, **không render**.

## Sinh recipe bằng model (Phase 0)

```bash
npm run generate -- --case evals/cases/fire-001.md
```

Gửi một yêu cầu qua Codex CLI (`gpt-6.2-sol`, reasoning medium) rồi lưu mọi thứ vào `evals/runs/<run-id>/`:
`prompt.md` (đúng những gì model nhận), `manifest.json` (model, bản CLI, cờ, hash của từng file context, thời gian,
token, số lần gọi tool, kết quả kiểm tra), `events.jsonl`, `response.txt`, `recipe.json`, `inspector.txt`. Recipe hợp
lệ được chép sang `public/recipes/runs/<run-id>.json` để mở preview. Model chạy trong thư mục trống, không đọc config
người dùng, sandbox chỉ đọc: chỉ thấy prompt. Variant `A` (baseline) = hợp đồng đầu ra `src/harness/contract.md` +
yêu cầu. Lý do từng lựa chọn: `docs/decisions.md`.

```bash
npm run screenshot -- --recipe runs/<run-id> --out <thư mục> --times 0.05,0.3,1
```

Chụp các frame đóng băng bằng Chrome headless (cần `npm run dev`), ghi `render-settings.json` cạnh ảnh.

## Prompt thử (playground)

Trên trang preview (`npm run dev`), thanh **Chat** bên trái (cao hết màn hình; "‹ Ẩn chat" để thu lại) gửi yêu cầu tới model hiện tại (cùng `SETTINGS` trong
`src/harness/run.ts`). Recipe hợp lệ tự mở trong preview. Không hiện ở chế độ đóng băng (`?t=`). Có ba chế độ:

| Chế độ | Model trả về | Ghi chú |
|---|---|---|
| Cả hiệu ứng | cả recipe | như baseline: một prompt ra cả hiệu ứng |
| Kế hoạch lớp | kế hoạch lớp (`schemas/layer-plan.schema.json`) | sửa trong panel (id, vai trò, blend, thời gian, nhiệm vụ, phát hạt, chuyển động, hình; thêm/bỏ/đổi thứ tự lớp), rồi **Tạo hiệu ứng theo kế hoạch** |
| Sửa một lớp | một emitter | chỉ lớp được chọn đổi; runner chép các emitter khác nguyên văn từ recipe đang xem |

Thanh chat gồm: chọn phiên, các tab chat, tin nhắn (yêu cầu bên phải, trả lời của model bên trái, "Chi tiết" mở số
liệu và prompt đã gửi, lượt kế hoạch có bảng sửa kế hoạch), rồi ô nhập ở dưới (chế độ, yêu cầu, nút "Context" mở các
tuỳ chọn gửi kèm). Preview chiếm phần còn lại; **Lớp trong preview** ở góc phải dưới (màn hẹp dưới 760 px: nằm trong
thanh chat).

**Chat tách theo lớp.** Tab **Hiệu ứng** là chat của cả hiệu ứng (Cả hiệu ứng, Kế hoạch lớp, tạo theo kế hoạch); mỗi lớp
của recipe đang xem có tab chat riêng chỉ gồm các lần sửa lớp đó. Bấm tab một lớp (hoặc "sửa" trong Lớp trong
preview) là chuyển sang Sửa lớp với lớp đó. Khi nhớ lịch sử, lượt sửa lớp gửi kèm chat hiệu ứng và chat của chính lớp
đó, không gửi chat của lớp khác; lượt của chat hiệu ứng không gửi các lần sửa lớp (recipe đang xem đã chứa chúng).
Quy tắc nằm trong `src/playground-chat.ts`, dùng chung cho panel và runner.
Khung **Lớp trong preview** bật/tắt hoặc solo từng emitter trong preview (chỉ preview, recipe không đổi; bỏ bớt lớp
thì số ngẫu nhiên của các lớp còn lại khác bản đủ lớp).

Context được lưu theo **phiên** trong `evals/playground/<phiên>/` (bỏ qua trong git):
- `turns/<nn>.json`: loại lượt, yêu cầu, lựa chọn context, trạng thái, context đã ghép (file + hash, các section, lượt
  nào được đưa vào, recipe gốc), kết quả, ghi chú (ví dụ id emitter khác kế hoạch).
- `turns/<nn>/`: `prompt.md` là đúng những gì model nhận, cùng `manifest.json`, `events.jsonl`, `response.txt` và
  `recipe.json` + inspector (hoặc `plan.json`).

**Hướng dẫn theo lớp** (bật mặc định, cho Kế hoạch lớp / Sinh recipe / Sửa lớp): mỗi lớp có một **loại** (flash,
energy-core, gas-puffs, smoke, sparks, embers, debris, shockwave, glints, stream, other), và context chỉ nhận đúng
entry của `knowledge/layer-types.md` cho các lớp đang làm: dùng khi nào, công thức field, ràng buộc cứng, lỗi hay gặp,
cách kiểm. Kế hoạch lớp nhận hướng dẫn chung + danh sách loại để model chọn `type`; Sinh recipe nhận entry của mọi loại
trong kế hoạch; Sửa lớp nhận entry của loại lớp đó (lấy từ kế hoạch, hoặc đoán từ field, đổi được ở ô "loại"). Khi
tick "Kèm toàn bộ knowledge" thì hướng dẫn đã nằm trong đó nên không lặp lại.

Context của một lượt: hợp đồng đầu ra (luôn có) → knowledge trong `knowledge/manifest.json` nếu tick "Kèm toàn bộ
knowledge" (bản draft, chỉ để thử) → hướng dẫn theo lớp → hướng dẫn của bước (`src/harness/plan-contract.md` hoặc `layer-contract.md`) → nếu tick
"Nhớ lịch sử phiên": mọi yêu cầu trước trong phiên → recipe gốc (recipe đang xem, hoặc recipe hợp lệ gần nhất) hoặc kế
hoạch đã sửa → yêu cầu mới. Không có section thêm thì prompt trùng từng byte với prompt của baseline A. "Phiên mới" bắt
đầu với context trống. "Xoá" xoá hẳn phiên đang chọn (lượt, output của model, recipe trong
`public/recipes/playground/<phiên>/`); "Dọn" xoá mọi phiên khác. Phiên đang chạy một lượt không bị xoá; capture của
inspector (`.inspector/`) là cache chung nên giữ nguyên. Mỗi phiên chạy một lượt một lúc; nút "Dừng" dừng model. Chạy lại một lượt bằng tay:
`npm run playground -- turn --session <id> --turn <n>`.

## Baseline (Phase 1)

```bash
npm run baseline -- --id <id> [--variant A] [--repeats 2] [--concurrency 3] [--cases fire-002,fire-003]
npm run scores -- --id <id>
```

`baseline` chạy mọi case trong `evals/cases/index.json` × số lần lặp qua một variant với cùng cài đặt. Kết quả ghi vào
`evals/baselines/<id>/`:
- `baseline.json`: điều kiện chạy (model, hash context/schema/rubric, git).
- `runs/<case>-r<n>/`: từng lần chạy.
- `summary.md`: tính hợp lệ, giới hạn của case, findings.

Một id đã có thì không bị ghi đè.

Sau khi Codex chấm theo `evals/rubric.md` vào `review/<batch>/scores.json`, `scores` gộp lại thành `scores.md`
(trung bình dev/holdout, từng case, lỗi của các run dev). Baseline đầu tiên: `evals/baselines/a-20261208/report.md`.

## Kiến thức (Phase 2)

`knowledge/` gồm 9 file kiến thức nháp. Mỗi mục thuộc một loại: engine, tested, hypothesis hoặc style.
`npm run knowledge` ghi `knowledge/manifest.json`, danh sách file được phép đưa vào context. Thêm `--check` để kiểm
tra manifest còn khớp với các file không. Phân tích làm bằng chứng nằm trong `knowledge/analysis/`. Recipe ứng viên
để duyệt nằm trong `public/recipes/candidates/`.

Preview giờ có nền xám `#474747` (D11).

Reference: `references/fire-explosion/README.md` (4 vụ nổ lửa từ playable của công ty, có nguồn; chưa có ảnh render)
và `references/real-fire/` (lửa cháy liên tục từ ParticlePower: bảng lớp + `target.json` để chấm thông số).

## Chấm thông số theo reference

```bash
npm run refscore -- --ref references/real-fire/target.json <tên|path.json|thư mục lượt> [...]
```

So từng lớp của recipe (nhận vai trò theo từ khoá trong id) với khoảng giá trị của reference: loop/prewarm, cỡ,
lifetime, tốc độ, số hạt/giây, độ cao phát… In số kiểm đạt và kiểm nào trượt. Chỉ đọc recipe, không chạy engine.

## Kiểm recipe không cần engine (lint)

```bash
npm run lint -- fire-explosion [candidates/crate-pop ...] [--case fire-002]
```

In lỗi `checkRecipe` (Gate 1), cảnh báo tĩnh W1–W7 và số quad lớn (chỉ để tham khảo). `--case` lấy giới hạn của case
cho W6/W7. Cảnh báo không làm lệnh thất bại; chỉ recipe không hợp lệ mới trả mã 1. Quy tắc và ngưỡng:
`docs/testing-and-evaluation.md`. Recipe mẫu có lỗi cố ý: `public/recipes/lint-fixtures/`.

## Luồng

```text
public/recipes/*.json
   │ fetch + checkRecipe()                       src/recipe.ts
   ▼
ParticleRecipe (Y-up, mét, giây, curve 0–1, màu hex sRGB)
   │ renderers[id].mount(canvas).load(recipe)    src/renderers/index.ts
   ▼
babylon-unity adapter                            src/renderers/babylon-unity/adapter.ts
   │ toUnityData(): mỗi emitter → IUnityParticleSystemData (giống Inspector Unity)   …/toUnityData.ts
   ▼
UnityParticleSystem × N  (mô phỏng CPU, vẽ bằng thin instances)  src/renderers/babylon-unity/engine/
   ▼
Babylon scene: camera fit 2 s đầu, tự phát lại 0,4 s sau khi hết hạt
```

Ví dụ một dòng recipe đi qua adapter:

| Recipe | Thành |
|---|---|
| `"lifetimeSec": [0.35, 0.6]` | `main.startLifetime = { mode: 3, minScalar: 0.35, scalar: 0.6 }` |
| `"sizeCurve": [[0,0.4],[0.25,1],[1,0.6]]` | `sizeOverLifetime.x` = AnimationCurve tuyến tính 3 key |
| `"blend": "additive"` | `UnityParticleMaterial.blend = [5, 1]` (SrcAlpha One) |
| `"shape": {"type": "cone"}` | `shape.shapeType = 4`, `shape.rotation = [-90,0,0]` (Unity bắn theo +Z, recipe theo +Y) |

Field adapter không làm đúng được → `AdapterIssue` (hiện trên overlay + console), không bỏ qua âm thầm.

## Recipe v0.2.0

Xem kiểu `ParticleRecipe` trong `src/recipe.ts` và ví dụ `public/recipes/fire-explosion.json` (0.1.0) và
`public/recipes/references/real-fire.json` (0.2.0, lặp). Recipe 0.1.0 vẫn hợp lệ nếu không dùng field mới.

- `loop` (emitter): lặp chu kỳ `durationSec` của lớp mãi; burst bắn lại đầu mỗi chu kỳ. Hiệu ứng có lớp lặp thì
  `durationSec` của recipe chỉ là thời gian xem (cửa sổ capture của inspector).
- `prewarm` (emitter, chỉ khi `loop`): lớp hiện ra đã đầy hạt, như đã chạy một lifetime dài nhất.
- `shape.offsetM` [x, y, z]: vị trí shape so với gốc (mét), không đổi hướng phát.

- `drag`: tốc độ mất đi mỗi giây (m/s²), như drag của Unity khi không nhân theo size/velocity.
- `shape.type`: `point` (phát mọi hướng từ một điểm), `sphere`, `hemisphere` và `cone` mở lên trên (+Y).
- `render.texture`: chỉ `soft` hoặc `default` (allowlist, file trong `engine/assets/`).
- Gradient màu và `opacityCurve` tối đa 8 key (giới hạn của Unity).

## Thêm một renderer

1. Tạo `src/renderers/<id>/adapter.ts`, export một `RendererAdapter` (`src/renderers/types.ts`).
2. Thêm vào `renderers` trong `src/renderers/index.ts`.
3. Mở `?renderer=<id>`.

## Engine chép sang

`src/renderers/babylon-unity/engine/` là bản chép của gói `babylon-unity-particles` (xem `SOURCE.md` trong đó). Cần
`@babylonjs/core` 9.38.0 và `optimizeDeps.exclude: ["@babylonjs/core"]` trong `vite.config.ts` (nếu thiếu: có hai bản
Babylon, shader không tìm thấy, console báo `Offending line … <!DOCTYPE html>`).

## Particle inspector (M0–M4 xong)

Chạy recipe không cần trình duyệt, bước thời gian cố định, `Math.random` có seed, ghi lại mọi hạt ở mọi bước. Đặc tả:
`docs/particle-inspector-spec.md`.

```bash
npm run inspect -- capture --recipe fire-explosion
```

- Tuỳ chọn: `--seed n`, `--dt 1/60`, `--max-sec s`, `--max-sample-mb n`, `--force` (chụp lại dù đã có run cùng điều kiện).
- Kết quả ở `.inspector/runs/<run-id>/`, không commit: `manifest.json` (điều kiện chạy, số hạt sinh/chết từng emitter,
  giới hạn), `recipe.json`, `unity-data.json`, `samples.ndjson` (mọi hạt ở mọi bước), `events.ndjson` (sinh, chết,
  emitter bắt đầu/kết thúc, chạm maxParticles), `analysis.json` (kết quả phân tích). Giữ 50 run mới nhất.
- Sau khi chụp, lệnh in bản tổng quan (≤ 1.500 token ước tính): điều kiện chạy, giới hạn, timeline, mỗi emitter một
  khối (số hạt, chuyển động, vòng đời, không gian, số kiểm tra khớp với recipe) và các phát hiện R1–R7, ví dụ hạt tắt
  đột ngột (R2) hay chạm `maxParticles` (R3). Mỗi phát hiện chỉ tới các bằng chứng `E..` và lệnh xem tiếp. Báo cáo đầy
  đủ: `report.md` / `report.json` trong thư mục run. Sửa code phân tích thì run cũ được phân tích lại từ file đã lưu,
  không cần chụp lại.
- Hỏi tiếp, dùng run id trong tổng quan:

  ```bash
  npm run inspect -- report --run <run-id> [--format md|json] [--budget-tokens n]
  npm run inspect -- emitter --run <run-id> --id sparks --sections lifecycle,conformance [--from 0.3 --to 0.5]
  npm run inspect -- evidence --run <run-id> --id E53,E54
  npm run inspect -- events --run <run-id> --emitter sparks --type death --limit 10 [--cursor 10]
  ```

- Mã thoát: 0 ok, 1 recipe sai, 2 tham số sai, 3 không có run / emitter / bằng chứng đó.
- Nhiều seed: `capture --recipe fire-explosion --seeds 1,2,3` (2–32 seed) chụp mỗi seed một run và gom thành nhóm
  `<recipe>-seeds-<hash>`. Tổng quan nhóm ghi min/trung vị/max qua các seed, và mỗi phát hiện xảy ra ở bao nhiêu seed.
  `report --run <nhóm>` in lại tổng quan đó; `emitter`, `evidence`, `events` cần một run thành viên.
- So hai run hoặc hai nhóm (trước và sau khi sửa recipe):

  ```bash
  npm run inspect -- compare --baseline <id> --candidate <id> [--tolerance-file f.json] [--budget-tokens n] [--all]
  ```

  In phần recipe khác nhau (JSON pointer), các số đo đổi quá ngưỡng, kiểm tra khớp recipe đổi kết quả, phát hiện thêm/
  bớt. Nếu `dt`, seed, engine, adapter, code capture, bước ghi hạt hay cửa sổ `--max-sec` khác nhau thì dòng đầu là
  `UNCONTROLLED: …` và không quy thay đổi nào cho chỗ sửa recipe. Ngưỡng mặc định: số đếm đổi là tính; thời gian > 1
  bước; giá trị liên tục > 5 % và trên mức sàn. File ngưỡng là JSON với các khoá `time_steps`, `relative`,
  `speed_mps`, `distance_m`, `accel_mps2`, `curve`, `fraction`.
- Agent (Claude Code) làm theo quy trình trong `CLAUDE.md`: chụp trước, đọc tổng quan, chỉ hỏi phần cần, mỗi nhận
  định gắn với một bằng chứng và một trường của recipe; trước khi nói một chỉnh sửa tốt hơn thì `compare` với cùng seed
  và `dt`.
- Benchmark M4 (inspector so với xem ảnh preview qua Codex): `docs/benchmark-m4.md`.
- Burst vượt `maxParticles` không bị bỏ: phần dư sinh dần khi có chỗ (đặc điểm của engine).
- `npm test`: kiểm tra capture và phân tích. `npm run typecheck`: kiểm cả code trình duyệt lẫn code Node.
- So với preview thật: `npm run dev`, mở `/src/inspector/parity.html?recipe=fire-explosion`, phải ra `PARITY: identical`.
- Random của capture khác của preview đang chạy (preview dùng `Math.random` thật); luật mô phỏng thì như nhau.

Giới hạn và phần để sau:
- Số đo là trạng thái mô phỏng (vị trí, vận tốc, màu, alpha), không phải pixel: texture, blend, độ dài vệt, thứ tự vẽ
  phải xem bằng ảnh (quy trình codex-visual-review).
- Preview chưa dừng được ở đúng thời điểm `t` với cùng random của capture (để sau, spec mục 15).
- Chưa có: đo hiệu năng, emitter di chuyển/xoay, hiệu ứng lặp, sub-emitter, renderer thứ hai, MCP server.
- Ngưỡng của các luật R1–R7 còn là hằng số trong code (chưa chỉnh qua file được).
- Engine chép sang không bị sửa: capture thay `Math.random` bằng bản có seed chỉ trong lúc chụp.

