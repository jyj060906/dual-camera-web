// 친구와 같이 찍기의 좌우 합성: 같은 크기(3:4)의 두 컷을 여백 없이 맞붙인다. 왼쪽은 초대한 사람, 오른쪽은 초대받은 사람.
// 미리보기와 저장 결과가 이 함수 하나를 같이 써서 좌우·위치가 어긋나지 않는다.
export const HALF_W = 720;
export const HALF_H = 960;
export const DUO_W = HALF_W * 2;
export const DUO_H = HALF_H;

// x·y는 -1~1(확대해서 남는 여유 안에서 옮긴 정도. +는 사진이 오른쪽·아래로), zoom은 1~2
export type Fit = { x: number; y: number; zoom: number };
export const NO_FIT: Fit = { x: 0, y: 0, zoom: 1 };

export function drawHalf(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, left: number, fit: Fit) {
  const k = Math.max(HALF_W / img.width, HALF_H / img.height) * fit.zoom;
  const w = img.width * k;
  const h = img.height * k;
  const dx = left - (w - HALF_W) / 2 + (fit.x * (w - HALF_W)) / 2;
  const dy = -(h - HALF_H) / 2 + (fit.y * (h - HALF_H)) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, 0, HALF_W, HALF_H); // 옆 사람 칸을 넘지 않는다
  ctx.clip();
  ctx.drawImage(img, dx, dy, w, h);
  ctx.restore();
}

export function drawDuo(canvas: HTMLCanvasElement, left: HTMLImageElement, right: HTMLImageElement, leftFit: Fit, rightFit: Fit) {
  canvas.width = DUO_W;
  canvas.height = DUO_H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, DUO_W, DUO_H);
  drawHalf(ctx, left, 0, leftFit);
  drawHalf(ctx, right, HALF_W, rightFit);
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("사진을 불러오지 못했어요."));
    img.src = src;
  });
}
