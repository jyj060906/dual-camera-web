// 주고받기의 반쪽 사진: 같은 크기(3:4)의 두 컷을 여백 없이 맞붙인다. 먼저 보낸 사람이 왼쪽(또는 위), 받은 사람이 오른쪽(또는 아래).
// 각자 자기 컷의 위치·확대를 정한 뒤 그 모양대로 잘라서 올리므로, 미리보기와 저장 결과가 같다.
export const HALF_W = 720;
export const HALF_H = 960;

// x·y는 -1~1(확대해서 남는 여유 안에서 옮긴 정도. +는 사진이 오른쪽·아래로), zoom은 1~2
export type Fit = { x: number; y: number; zoom: number };
export type Layout = "side" | "stack"; // 좌우 / 위아래
export const pairSize = (layout: Layout) => (layout === "stack" ? { w: HALF_W, h: HALF_H * 2 } : { w: HALF_W * 2, h: HALF_H });
export const NO_FIT: Fit = { x: 0, y: 0, zoom: 1 };

function drawHalf(ctx: CanvasRenderingContext2D, img: HTMLImageElement, left: number, fit: Fit, top = 0) {
  const k = Math.max(HALF_W / img.width, HALF_H / img.height) * fit.zoom;
  const w = img.width * k;
  const h = img.height * k;
  const dx = left - (w - HALF_W) / 2 + (fit.x * (w - HALF_W)) / 2;
  const dy = top - (h - HALF_H) / 2 + (fit.y * (h - HALF_H)) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, HALF_W, HALF_H); // 옆 사람 칸을 넘지 않는다
  ctx.clip();
  ctx.drawImage(img, dx, dy, w, h);
  ctx.restore();
}

// 두 칸을 그린다. first는 먼저 보낸 컷(왼쪽·위), second는 받은 사람의 컷(오른쪽·아래). 아직 없는 칸(null)은 비워 둔다.
type Cut = { img: HTMLImageElement; fit: Fit } | null;
export function drawPair(canvas: HTMLCanvasElement, first: Cut, second: Cut, layout: Layout) {
  const { w, h } = pairSize(layout);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#8a8a8a";
  ctx.fillRect(0, 0, w, h);
  if (first) drawHalf(ctx, first.img, 0, first.fit);
  if (second) drawHalf(ctx, second.img, layout === "side" ? HALF_W : 0, second.fit, layout === "stack" ? HALF_H : 0);
}

const toJpeg = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("사진을 만들지 못했어요."))), "image/jpeg", 0.92));

// 내 컷을 확인 화면에서 맞춘 모양대로 잘라낸다.
export async function cropHalf(img: HTMLImageElement, fit: Fit): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = HALF_W;
  canvas.height = HALF_H;
  drawHalf(canvas.getContext("2d")!, img, 0, fit);
  return toJpeg(canvas);
}

export async function joinHalves(first: HTMLImageElement, second: HTMLImageElement, layout: Layout): Promise<Blob> {
  const canvas = document.createElement("canvas");
  drawPair(canvas, { img: first, fit: NO_FIT }, { img: second, fit: NO_FIT }, layout);
  return toJpeg(canvas);
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("사진을 불러오지 못했어요."));
    img.src = src;
  });
}
