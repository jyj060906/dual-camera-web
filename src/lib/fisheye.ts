// 어안 효과: 가운데는 볼록하게 커지고 가장자리는 둥글게 휜다. 화면 미리보기와 저장이 같은 함수를 쓴다.
export type Fisheye = { on: boolean; strength: number; frame: boolean }; // strength 0~100, frame = 검은 원형 프레임
export const NO_FISHEYE: Fisheye = { on: false, strength: 55, frame: true };

// canvas의 그림을 제자리에서 휘게 한다. 거리 r(모서리 = 1)인 화소는 r(1+kr²)/(1+k) 위치에서 가져온다.
// 모서리는 모서리에서 가져오므로 빈 곳이 생기지 않는다.
export function applyFisheye(canvas: HTMLCanvasElement, fish: Fisheye): void {
  if (!fish.on) return;
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext("2d")!;
  const src = ctx.getImageData(0, 0, W, H).data;
  const out = ctx.createImageData(W, H);
  const k = (fish.strength / 100) * 1.3;
  const cx = (W - 1) / 2;
  const cy = (H - 1) / 2;
  const half = Math.hypot(cx, cy);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r2 = (dx * dx + dy * dy) / (half * half);
      const m = (1 + k * r2) / (1 + k);
      const sx = cx + dx * m;
      const sy = cy + dy * m;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(W - 1, x0 + 1);
      const y1 = Math.min(H - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const o = (y * W + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = src[(y0 * W + x0) * 4 + c] * (1 - fx) + src[(y0 * W + x1) * 4 + c] * fx;
        const bottom = src[(y1 * W + x0) * 4 + c] * (1 - fx) + src[(y1 * W + x1) * 4 + c] * fx;
        out.data[o + c] = top * (1 - fy) + bottom * fy;
      }
    }
  }
  ctx.putImageData(out, 0, 0);
  if (!fish.frame) return;
  // 모서리를 덮는 검은 원형 프레임(안쪽 가장자리는 부드럽게 어두워진다)
  const R = half * 0.84;
  const g = ctx.createRadialGradient(W / 2, H / 2, R * 0.86, W / 2, H / 2, R);
  g.addColorStop(0, "rgba(5,3,0,0)");
  g.addColorStop(0.72, "rgba(5,3,0,0.55)");
  g.addColorStop(1, "rgba(5,3,0,1)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}
