// 사진 위에 그리기. 획은 좌표(사진 너비 = 1)로 저장하고, 화면과 저장 이미지가 같은 함수로 다시 그린다.
// 획마다 따로 판에 그린 뒤 불투명도를 한 번만 적용하므로, 한 획 안에서 겹쳐 지나가도 더 진해지지 않는다.

export type PenKind = "pencil" | "ballpoint" | "marker" | "puffy";
export type StrokeKind = PenKind | "eraser";
export type Stroke = {
  kind: StrokeKind;
  color: string;
  width: number; // 사진 너비 대비(화면의 숫자 = width × 1080)
  opacity: number; // 0~1
  points: { x: number; y: number }[]; // x·y 모두 사진 너비 대비
  seed: number; // 연필 질감의 흔들림
};
export type PenSetting = { color: string; width: number; opacity: number }; // width·opacity는 화면에 보이는 숫자(px@1080, %)

export const PENS: { id: PenKind; label: string }[] = [
  { id: "pencil", label: "연필" },
  { id: "ballpoint", label: "볼펜" },
  { id: "marker", label: "형광펜" },
  { id: "puffy", label: "3D펜" },
];
export const DEFAULT_PENS: Record<PenKind, PenSetting> = {
  pencil: { color: "#3a3a3a", width: 10, opacity: 90 },
  ballpoint: { color: "#1f4fd8", width: 8, opacity: 100 },
  marker: { color: "#ffe63b", width: 48, opacity: 45 },
  puffy: { color: "#ff5fa8", width: 34, opacity: 100 },
};
export const DEFAULT_ERASER = 40;
export const PEN_COLORS = ["#0a0a0a", "#ffffff", "#3a3a3a", "#ff3b30", "#ff5fa8", "#ffe63b", "#35c759", "#1f4fd8", "#8a5cff"];

const rng = (seed: number) => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

// 점들을 부드럽게 잇는다(중간점을 지나는 곡선). dx·dy는 px.
function trace(ctx: CanvasRenderingContext2D, s: Stroke, W: number, dx = 0, dy = 0) {
  const p = s.points.map((q) => ({ x: q.x * W + dx, y: q.y * W + dy }));
  ctx.beginPath();
  ctx.moveTo(p[0].x, p[0].y);
  if (p.length === 1) ctx.lineTo(p[0].x + 0.01, p[0].y);
  for (let i = 1; i < p.length - 1; i++) ctx.quadraticCurveTo(p[i].x, p[i].y, (p[i].x + p[i + 1].x) / 2, (p[i].y + p[i + 1].y) / 2);
  if (p.length > 1) ctx.lineTo(p[p.length - 1].x, p[p.length - 1].y);
  ctx.stroke();
}

const mix = (hex: string, to: number, t: number) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (to - v) * t));
  return `rgb(${c.join(",")})`;
};

let grain: HTMLCanvasElement | null = null;
function grainTile() {
  if (grain) return grain;
  grain = Object.assign(document.createElement("canvas"), { width: 128, height: 128 });
  const ctx = grain.getContext("2d")!;
  const data = ctx.createImageData(128, 128);
  const r = rng(23);
  for (let i = 3; i < data.data.length; i += 4) data.data[i] = r() < 0.45 ? Math.round(r() * 220) : 0;
  ctx.putImageData(data, 0, 0);
  return grain;
}

// 획이 차지하는 영역(굵기·그림자 여유 포함). 이 안에서만 그려서 획이 많아도 느려지지 않는다.
type Area = { x: number; y: number; w: number; h: number };
function areaOf(s: Stroke, W: number, H: number): Area {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of s.points) {
    x0 = Math.min(x0, p.x * W);
    y0 = Math.min(y0, p.y * W);
    x1 = Math.max(x1, p.x * W);
    y1 = Math.max(y1, p.y * W);
  }
  const m = s.width * W * 1.2 + 4;
  const x = Math.max(0, Math.floor(x0 - m));
  const y = Math.max(0, Math.floor(y0 - m));
  return { x, y, w: Math.min(W, Math.ceil(x1 + m)) - x, h: Math.min(H, Math.ceil(y1 + m)) - y };
}

// 획 하나를 빈 판에 불투명하게 그린다.
function drawOne(ctx: CanvasRenderingContext2D, s: Stroke, W: number, area: Area) {
  const w = Math.max(0.5, s.width * W);
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.strokeStyle = s.color;
  if (s.kind === "pencil") {
    // 살짝 어긋난 가는 선 여러 겹 + 종이 결(사진 크기에 비례해서 화면과 저장이 같은 무늬다)
    const r = rng(s.seed);
    ctx.lineWidth = w * 0.45;
    ctx.globalAlpha = 0.75;
    for (let i = 0; i < 5; i++) trace(ctx, s, W, (r() - 0.5) * w * 0.6, (r() - 0.5) * w * 0.6);
    ctx.globalAlpha = 1;
    const pattern = ctx.createPattern(grainTile(), "repeat")!;
    const k = W / 1080;
    pattern.setTransform(new DOMMatrix([k * 1.6, 0, 0, k * 1.6, 0, 0]));
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = pattern;
    ctx.fillRect(area.x, area.y, area.w, area.h);
    ctx.globalCompositeOperation = "source-over";
  } else if (s.kind === "puffy") {
    // 그림자 → 어두운 가장자리 → 몸통 → 밝은 면 → 하이라이트
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = w * 0.25;
    ctx.shadowOffsetY = w * 0.18;
    ctx.strokeStyle = mix(s.color, 0, 0.38);
    ctx.lineWidth = w;
    trace(ctx, s, W);
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = s.color;
    ctx.lineWidth = w * 0.76;
    trace(ctx, s, W, -w * 0.04, -w * 0.06);
    ctx.strokeStyle = mix(s.color, 255, 0.35);
    ctx.lineWidth = w * 0.42;
    trace(ctx, s, W, -w * 0.09, -w * 0.13);
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = w * 0.14;
    trace(ctx, s, W, -w * 0.16, -w * 0.22);
  } else {
    ctx.lineWidth = w;
    trace(ctx, s, W);
  }
}

// 획 하나를 따로 그릴 작업 판. 하나를 계속 다시 쓴다(움직일 때마다 새로 만들면 아이폰 메모리가 넘쳐 화면이 다시 열린다).
let scratch: HTMLCanvasElement | null = null;

// 판 위에 획 하나를 더한다. 지우개는 그 판(그린 선)만 지운다.
export function addStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
  const { width: W, height: H } = ctx.canvas;
  if (!s.points.length) return;
  const area = areaOf(s, W, H);
  if (area.w <= 0 || area.h <= 0) return;
  scratch ??= document.createElement("canvas");
  if (scratch.width !== W || scratch.height !== H) {
    scratch.width = W;
    scratch.height = H;
  }
  const t = scratch.getContext("2d")!;
  t.save();
  t.clearRect(area.x, area.y, area.w, area.h);
  t.beginPath();
  t.rect(area.x, area.y, area.w, area.h);
  t.clip();
  drawOne(t, s.kind === "eraser" ? { ...s, color: "#000000" } : s, W, area);
  t.restore();
  ctx.save();
  ctx.globalCompositeOperation = s.kind === "eraser" ? "destination-out" : "source-over";
  ctx.globalAlpha = s.kind === "eraser" ? 1 : s.opacity;
  ctx.drawImage(scratch, area.x, area.y, area.w, area.h, area.x, area.y, area.w, area.h);
  ctx.restore();
}

// 모든 획을 W×H 투명 판에 순서대로 그린다.
export function renderStrokes(strokes: Stroke[], W: number, H: number, target?: HTMLCanvasElement): HTMLCanvasElement {
  const layer = target ?? document.createElement("canvas");
  layer.width = W;
  layer.height = H;
  const ctx = layer.getContext("2d")!;
  for (const s of strokes) addStroke(ctx, s);
  return layer;
}
