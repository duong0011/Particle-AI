# Nguồn của engine render

Thư mục này là bản chép nguyên (chưa sửa) của gói `babylon-unity-particles`:

- Từ: `/Volumes/Volumes/UnityProject/Supercent/babylon-PS-test/dist/babylon-unity-particles/` (`src/`, `assets/`)
- Ngày chép: 2026-12-08
- Bản build: xem `BUILD.txt` (babylon-PS-test `b62ed97` + 2 file sửa chưa commit)
- Tài liệu cơ chế: `babylon-PS-test/demo/RENDER_PS.md`
- Cần `@babylonjs/core` **9.38.0**

Engine mô phỏng và vẽ ParticleSystem kiểu Unity (Luna 7.2 + Supercent Luna Particle Patch 1.7.1) bằng Babylon.js.
Particle AI chỉ dùng `UnityParticleSystem` trực tiếp (qua `../adapter.ts`), không dùng bundle xuất từ library.

Khi sửa file trong đây, ghi lại thay đổi ở cuối file này để còn đối chiếu với bản gốc.

## Thay đổi so với bản gốc

(chưa có)
