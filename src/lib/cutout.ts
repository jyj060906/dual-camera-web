// 누끼 스티커: 사진에서 고른 피사체만 남기고 배경을 투명하게 만든다.
// 개인정보 점검과 같은 MediaPipe를 쓴다. 사진은 기기 밖으로 나가지 않고, 모델 파일만 처음 한 번 내려받는다.
import type { ImageSegmenter, InteractiveSegmenterLegacy } from "@mediapipe/tasks-vision";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const DETECT_MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/deeplab_v3/float32/1/deeplab_v3.tflite";
const TAP_MODEL = "https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite";

let detector: Promise<ImageSegmenter> | null = null;
function getDetector() {
  detector ??= (async () => {
    const { ImageSegmenter, FilesetResolver } = await import("@mediapipe/tasks-vision");
    return ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks(WASM), {
      baseOptions: { modelAssetPath: DETECT_MODEL, delegate: "CPU" },
      runningMode: "IMAGE",
      outputCategoryMask: true,
      outputConfidenceMasks: false,
    });
  })().catch((e) => {
    detector = null; // 실패하면 다음에 다시 시도할 수 있게 비운다
    throw e;
  });
  return detector;
}

let tapper: Promise<InteractiveSegmenterLegacy> | null = null;
function getTapper() {
  tapper ??= (async () => {
    const { InteractiveSegmenterLegacy, FilesetResolver } = await import("@mediapipe/tasks-vision");
    return InteractiveSegmenterLegacy.createFromOptions(await FilesetResolver.forVisionTasks(WASM), {
      baseOptions: { modelAssetPath: TAP_MODEL, delegate: "CPU" },
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });
  })().catch((e) => {
    tapper = null;
    throw e;
  });
  return tapper;
}

// 피사체 하나의 영역. alpha는 w×h 크기의 0~1 값이고, x·y는 사진 안의 대표 지점(0~1).
export type Mask = { w: number; h: number; alpha: Float32Array };
export type Subject = { id: number; label: string; x: number; y: number; area: number; mask: Mask | null };

// 분할 모델(PASCAL VOC)이 알아보는 종류
const PERSON = 15; // 종류 이름은 자주 틀려서(강아지를 말로 보는 식) 사람만 이름을 붙인다.

// 값이 같은 이웃끼리 묶는다(4방향). 묶음마다 칸 번호 목록을 돌려준다.
function components(w: number, h: number, key: (i: number) => number): { key: number; cells: number[] }[] {
  const seen = new Uint8Array(w * h);
  const out: { key: number; cells: number[] }[] = [];
  for (let start = 0; start < w * h; start++) {
    const k = key(start);
    if (seen[start] || k === 0) continue;
    const cells = [start];
    seen[start] = 1;
    for (let n = 0; n < cells.length; n++) {
      const i = cells[n];
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < w * h && !seen[j] && key(j) === k) {
          seen[j] = 1;
          cells.push(j);
        }
      }
    }
    out.push({ key: k, cells });
  }
  return out;
}

// 묶음 안에서 가운데에 가장 가까운 칸(오목한 모양이어도 대상 위의 점이 된다)
function anchor(cells: number[], w: number) {
  let sx = 0;
  let sy = 0;
  for (const i of cells) {
    sx += i % w;
    sy += Math.floor(i / w);
  }
  const cx = sx / cells.length;
  const cy = sy / cells.length;
  let best = cells[0];
  let d = Infinity;
  for (const i of cells) {
    const q = (i % w - cx) ** 2 + (Math.floor(i / w) - cy) ** 2;
    if (q < d) {
      d = q;
      best = i;
    }
  }
  return best;
}

// 사진에서 알아볼 수 있는 피사체를 큰 것부터 찾는다. 없으면 빈 목록(직접 눌러 고른다).
export async function detectSubjects(img: HTMLImageElement): Promise<Subject[]> {
  const result = (await getDetector()).segment(img);
  const mask = result.categoryMask;
  if (!mask) return [];
  const w = mask.width;
  const h = mask.height;
  const cat = mask.getAsUint8Array();
  const found = components(w, h, (i) => cat[i])
    .filter((c) => c.cells.length > w * h * 0.015)
    .sort((a, b) => b.cells.length - a.cells.length)
    .slice(0, 6)
    .map((c, n) => {
      const label = c.key === PERSON ? "사람" : `대상 ${n + 1}`;
      const alpha = new Float32Array(w * h);
      for (const i of c.cells) alpha[i] = 1;
      const at = anchor(c.cells, w);
      return { id: n + 1, label, x: ((at % w) + 0.5) / w, y: (Math.floor(at / w) + 0.5) / h, area: c.cells.length / (w * h), mask: { w, h, alpha } };
    });
  result.close();
  return found;
}

// 누른 지점의 대상을 오려 낸 영역. coarse는 자동으로 찾은 대략의 영역으로, 일부만 잡혔을 때 채워 준다.
export async function maskAt(img: HTMLImageElement, x: number, y: number, coarse: Mask | null): Promise<Mask> {
  const result = (await getTapper()).segment(img, { keypoint: { x, y } });
  const masks = result.confidenceMasks;
  if (!masks?.length) throw new Error("대상을 찾지 못했어요.");
  const m = masks[masks.length - 1];
  const w = m.width;
  const h = m.height;
  const alpha = Float32Array.from(m.getAsFloat32Array());
  result.close();
  const at = Math.min(h - 1, Math.floor(y * h)) * w + Math.min(w - 1, Math.floor(x * w));
  if (alpha[at] < 0.5) for (let i = 0; i < alpha.length; i++) alpha[i] = 1 - alpha[i]; // 누른 곳이 있는 쪽이 대상이다

  // 누른 곳과 이어진 덩어리만 남긴다(떨어진 조각 제거).
  const keep = components(w, h, (i) => (alpha[i] >= 0.5 ? 1 : 0)).find((c) => c.cells.includes(at));
  if (keep) {
    const inside = new Uint8Array(w * h);
    for (const i of keep.cells) inside[i] = 1;
    for (let i = 0; i < alpha.length; i++) if (alpha[i] >= 0.5 && !inside[i]) alpha[i] = 0;
  }

  if (coarse) {
    const sample = (i: number) => {
      const cx = Math.min(coarse.w - 1, Math.floor((((i % w) + 0.5) / w) * coarse.w));
      const cy = Math.min(coarse.h - 1, Math.floor(((Math.floor(i / w) + 0.5) / h) * coarse.h));
      return coarse.alpha[cy * coarse.w + cx];
    };
    let total = 0;
    let covered = 0;
    for (let i = 0; i < alpha.length; i++) {
      if (sample(i) >= 0.5) {
        total++;
        if (alpha[i] >= 0.5) covered++;
      }
    }
    // 아주 일부(옷만 등)만 잡힌 경우에만 채운다. 붙어 있는 다른 대상까지 되살리지 않도록 기준을 낮게 둔다.
    if (total && covered / total < 0.35) for (let i = 0; i < alpha.length; i++) alpha[i] = Math.max(alpha[i], sample(i));
  }
  fillHoles(alpha, w, h);
  return { w, h, alpha };
}

// 대상 안에 갇힌 작은 구멍(얼굴의 밝은 부분처럼 모델이 놓친 곳)을 메운다. 팔과 몸 사이처럼 큰 틈은 그대로 둔다.
function fillHoles(alpha: Float32Array, w: number, h: number) {
  const solid = alpha.reduce((n, v) => n + (v >= 0.8 ? 1 : 0), 0);
  for (const c of components(w, h, (i) => (alpha[i] < 0.8 ? 1 : 0))) {
    const open = c.cells.some((i) => i % w === 0 || i % w === w - 1 || i < w || i >= w * (h - 1));
    if (!open && c.cells.length < solid * 0.06) for (const i of c.cells) alpha[i] = 1;
  }
}

const smooth = (v: number) => {
  const t = Math.min(1, Math.max(0, (v - 0.5) / 0.3)); // 경계를 조금 안쪽으로 잡아 원래 배경이 비치지 않게 한다
  return t * t * (3 - 2 * t);
};

export type Cutout = {
  base: string; // 오려낸 대상(투명 PNG, 둘레에 테두리·그림자 자리)
  src: string; // 지금 설정(테두리·그림자)이 반영된 그림. 화면과 저장이 이 한 장을 쓴다.
  ratio: number; // 너비/높이
  outline: boolean;
  shadow: boolean;
};

const PAD = 0.1; // 긴 변 대비 여백
const canvasOf = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

// 오려 낸 경계의 안팎 색이 얼마나 다른지(0~255). 모델은 아무것도 없는 사진에서도 덩어리를 만들어 내는데,
// 그런 경계는 안팎의 색이 같다.
function edgeContrast(img: HTMLImageElement, alpha: HTMLCanvasElement): number {
  const k = 240 / Math.max(alpha.width, alpha.height);
  const w = Math.max(8, Math.round(alpha.width * k));
  const h = Math.max(8, Math.round(alpha.height * k));
  const read = (source: CanvasImageSource) => {
    const c = canvasOf(w, h).getContext("2d", { willReadFrequently: true })!;
    c.drawImage(source, 0, 0, w, h);
    return c.getImageData(0, 0, w, h).data;
  };
  const color = read(img);
  const a = read(alpha);
  const D = 4; // 경계에서 이만큼 떨어진 두 점을 비교한다
  let sum = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (a[i + 3] < 128) continue;
      for (const [dx, dy] of [[D, 0], [-D, 0], [0, D], [0, -D]]) {
        if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) continue;
        const j = ((y + dy) * w + x + dx) * 4;
        if (a[j + 3] >= 128) continue;
        sum += (Math.abs(color[i] - color[j]) + Math.abs(color[i + 1] - color[j + 1]) + Math.abs(color[i + 2] - color[j + 2])) / 3;
        n++;
      }
    }
  }
  return n ? sum / n : 255; // 사진 가장자리에 꽉 찬 경우는 비교할 곳이 없다
}

const FAILED = "배경과 대상을 나누지 못했어요. 대상을 다시 누르거나 다른 사진을 골라 주세요.";

// 고른 영역들을 합쳐 작업 크기(긴 변 1200 이하)의 투명도 판을 만든다. 배경을 나누지 못했으면 오류.
// 손으로 다듬기는 이 판 위에 지우기·복원 자국을 더하는 것이라 AI를 다시 부르지 않는다.
export function makeAlpha(img: HTMLImageElement, masks: Mask[]): HTMLCanvasElement {
  const k = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.round(img.naturalWidth * k);
  const H = Math.round(img.naturalHeight * k);
  // 영역 값을 사진 크기의 투명도로 늘린다(부드럽게).
  const alpha = canvasOf(W, H);
  const ctx = alpha.getContext("2d")!;
  for (const m of masks) {
    const small = canvasOf(m.w, m.h);
    const data = new ImageData(m.w, m.h);
    for (let i = 0; i < m.alpha.length; i++) data.data[i * 4 + 3] = Math.round(smooth(m.alpha[i]) * 255);
    small.getContext("2d")!.putImageData(data, 0, 0);
    ctx.drawImage(small, 0, 0, W, H); // 여러 대상은 겹쳐서 합친다
  }
  if (edgeContrast(img, alpha) < 8) throw new Error(FAILED);
  const px = ctx.getImageData(0, 0, W, H).data;
  let solid = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] > 16) solid++;
  if (solid < W * H * 0.003 || solid > W * H * 0.97) throw new Error(FAILED);
  return alpha;
}

// 원본 사진에서 투명도 판이 있는 곳만 남겨 스티커 그림을 만든다(원본 사진은 그대로다).
export function cutoutFromAlpha(img: HTMLImageElement, alpha: HTMLCanvasElement): Cutout {
  const W = alpha.width;
  const H = alpha.height;
  const full = canvasOf(W, H);
  const ctx = full.getContext("2d")!;
  ctx.drawImage(img, 0, 0, W, H);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(alpha, 0, 0);

  const px = ctx.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (px[(y * W + x) * 4 + 3] > 16) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) throw new Error("남은 부분이 없어요. 복원 브러시로 남길 곳을 칠해 주세요.");

  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const s = Math.min(1, 900 / Math.max(bw, bh));
  const pad = Math.round(Math.max(bw, bh) * s * PAD);
  const out = canvasOf(Math.round(bw * s) + pad * 2, Math.round(bh * s) + pad * 2);
  out.getContext("2d")!.drawImage(full, x0, y0, bw, bh, pad, pad, Math.round(bw * s), Math.round(bh * s));
  const base = out.toDataURL("image/png");
  return { base, src: base, ratio: out.width / out.height, outline: false, shadow: false };
}

// 테두리·그림자를 바꾼 그림을 다시 만든다. 상자 크기는 그대로라서 대상의 위치·크기는 변하지 않는다.
export async function styleCutout(cut: Cutout, outline: boolean, shadow: boolean): Promise<Cutout> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("스티커를 만들지 못했어요."));
    img.src = cut.base;
  });
  const W = img.width;
  const H = img.height;
  const pad = (Math.max(W, H) * PAD) / (1 + PAD * 2);
  let subject: CanvasImageSource = img;
  if (outline) {
    // 대상의 모양을 둘레로 조금씩 밀어 찍어 흰 바탕을 만들고 그 위에 대상을 얹는다.
    const white = canvasOf(W, H);
    const w = white.getContext("2d")!;
    const r = pad * 0.22;
    for (let i = 0; i < 32; i++) w.drawImage(img, Math.cos((i / 32) * Math.PI * 2) * r, Math.sin((i / 32) * Math.PI * 2) * r);
    w.globalCompositeOperation = "source-in";
    w.fillStyle = "#ffffff";
    w.fillRect(0, 0, W, H);
    w.globalCompositeOperation = "source-over";
    w.drawImage(img, 0, 0);
    subject = white;
  }
  const out = canvasOf(W, H);
  const ctx = out.getContext("2d")!;
  if (shadow) {
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = pad * 0.5;
    ctx.shadowOffsetY = pad * 0.5;
  }
  ctx.drawImage(subject, 0, 0);
  return { ...cut, outline, shadow, src: out.toDataURL("image/png") };
}
