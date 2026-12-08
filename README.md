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
- Console: `preview.effect.stats()`, `preview.effect.issues`, `preview.host.camera`

Recipe lỗi thì trang chỉ liệt kê lỗi, **không render**.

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

## Recipe v0.1.0

Xem kiểu `ParticleRecipe` trong `src/recipe.ts` và ví dụ `public/recipes/fire-explosion.json`.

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

## Particle inspector (đang làm, M0–M3 xong)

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
- Agent (Claude Code) làm theo quy trình trong `CLAUDE.md`: chụp trước, đọc tổng quan, chỉ hỏi phần cần, mỗi nhận
  định gắn với một bằng chứng và một trường của recipe. `compare` (so hai run) và `--seeds` là M4.
- Burst vượt `maxParticles` không bị bỏ: phần dư sinh dần khi có chỗ (đặc điểm của engine).
- `npm test`: kiểm tra capture và phân tích. `npm run typecheck`: kiểm cả code trình duyệt lẫn code Node.
- So với preview thật: `npm run dev`, mở `/src/inspector/parity.html?recipe=fire-explosion`, phải ra `PARITY: identical`.
- Random của capture khác của preview đang chạy (preview dùng `Math.random` thật); luật mô phỏng thì như nhau.

