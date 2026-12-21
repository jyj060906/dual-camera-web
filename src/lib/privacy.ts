// 사진 속 개인정보 점검. 위치는 인식 도구(MediaPipe 얼굴 인식, Tesseract.js 글자 인식)가 찾는다.
// 사진은 기기 밖으로 나가지 않는다. 인식에 쓰는 모델 파일만 처음 한 번 인터넷에서 내려받는다.
import type { FaceDetector } from "@mediapipe/tasks-vision";
import type { Worker as OcrWorker } from "tesseract.js";

export type Slot = "big" | "small";
export type Facing = "user" | "environment";

export type Box = { x: number; y: number; w: number; h: number }; // 원본 사진의 픽셀 좌표

export type Region = {
  id: string;
  slot: Slot;
  kind: "face" | "text";
  box: Box;
  /** 화면에 보여 줄 설명 */
  label: string;
  /** true면 개인정보일 가능성이 커서 가리기를 미리 골라 둔다. false면 사용자가 정한다. */
  likely: boolean;
  /** true면 개인정보로 보이지 않는 일반 글자다. "글자 전부 가리기"를 눌렀을 때만 가린다. */
  generic?: boolean;
};

// MediaPipe 모델과 실행 파일은 공식 배포 주소에서 받는다.
const MEDIAPIPE_WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const FACE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";

let faceDetector: Promise<FaceDetector> | null = null;
function getFaceDetector(): Promise<FaceDetector> {
  faceDetector ??= (async () => {
    const { FaceDetector, FilesetResolver } = await import("@mediapipe/tasks-vision");
    const files = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM);
    return FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: FACE_MODEL, delegate: "CPU" },
      runningMode: "IMAGE",
      minDetectionConfidence: 0.4,
    });
  })().catch((e) => {
    faceDetector = null; // 실패하면 다음에 다시 시도할 수 있게 비운다
    throw e;
  });
  return faceDetector;
}

let ocrWorker: Promise<OcrWorker> | null = null;
function getOcrWorker(): Promise<OcrWorker> {
  ocrWorker ??= (async () => {
    const { createWorker } = await import("tesseract.js");
    return createWorker(["kor", "eng"]);
  })().catch((e) => {
    ocrWorker = null;
    throw e;
  });
  return ocrWorker;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("사진을 불러오지 못했어요."));
    img.src = src;
  });
}

// 개인정보로 볼 만한 글자 모양. 확실한 것만 likely로 둔다.
const PATTERNS: { re: RegExp; label: string }[] = [
  { re: /\d{6}\s?[-–]\s?[1-4]\d{6}/, label: "주민등록번호처럼 보이는 글자" },
  { re: /0\d{1,2}\s?[-.)]?\s?\d{3,4}\s?[-.]?\s?\d{4}/, label: "전화번호처럼 보이는 글자" },
  { re: /[\w.+-]+@[\w-]+\.[\w.-]+/, label: "이메일 주소처럼 보이는 글자" },
  { re: /\d{2,3}\s?[가-힣]\s?\d{4}/, label: "자동차 번호판처럼 보이는 글자" },
  { re: /\d(?:[\s-]?\d){6,}/, label: "긴 숫자" },
  { re: /\d{4,}/, label: "숫자" },
  // 주소: 시·도·군·구·읍·면·동·로·길 + 숫자(번지·호수), 또는 "○○시 ○○구 ○○동"처럼 행정구역이 이어진 글자
  { re: /[가-힣]+(?:시|도|군|구|읍|면|동|로|길)\s?\d+/, label: "주소처럼 보이는 글자" },
  { re: /[가-힣]+(?:시|도)\s?[가-힣]+(?:시|군|구)/, label: "주소처럼 보이는 글자" },
  { re: /[가-힣]*(?:아파트|빌라|오피스텔|호실|동\s?\d+호)/, label: "주소처럼 보이는 글자" },
];

export function classifyText(text: string): { label: string; likely: boolean } | null {
  const t = text.trim();
  if (t.length < 2) return null;
  for (const p of PATTERNS) if (p.re.test(t)) return { label: p.label, likely: true };
  // 한글 2~4자만 있는 줄은 이름표일 수 있다. 확실하지 않으니 사용자에게 묻는다.
  if (/^[가-힣]{2,4}$/.test(t)) return { label: "이름처럼 보이는 글자", likely: false };
  return null;
}

export type ScanOptions = {
  slot: Slot;
  src: string;
  /** 얼굴을 찾을지. 전면 사진의 얼굴은 본인이라 찾지 않는다. */
  faces: boolean;
  onStep?: (step: "face" | "text") => void;
};

export async function scanPhoto({ slot, src, faces, onStep }: ScanOptions): Promise<Region[]> {
  const img = await loadImage(src);
  const out: Region[] = [];

  if (faces) {
    onStep?.("face");
    const det = await getFaceDetector();
    det.detect(img).detections.forEach((d, i) => {
      const b = d.boundingBox;
      if (!b) return;
      // 뒤 카메라 사진에 찍힌 다른 사람의 얼굴이라서 가리기를 미리 골라 둔다(사용자가 그대로로 바꿀 수 있다).
      // 인식 박스는 눈·코·입 위주라 가로세로 1.4배로 키워 이마부터 턱까지 덮는다.
      out.push({
        id: `${slot}-face-${i}`,
        slot,
        kind: "face",
        box: growBox({ x: b.originX, y: b.originY, w: b.width, h: b.height }, FACE_GROW, img.naturalWidth, img.naturalHeight),
        label: "얼굴",
        likely: true,
      });
    });
  }

  onStep?.("text");
  const worker = await getOcrWorker();
  const { data } = await worker.recognize(img.src, {}, { blocks: true });
  let n = 0;
  type B = { x0: number; y0: number; x1: number; y1: number };
  const all: B[] = [];
  for (const block of data.blocks ?? []) for (const para of block.paragraphs) for (const line of para.lines) all.push(line.bbox);
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        const kind = classifyText(line.text);
        if (!kind) {
          // 개인정보로 보이지 않는 글자도 "글자 전부 가리기"를 위해 기억해 둔다. 너무 흐리게 읽힌 것은 뺀다.
          if (line.text.trim().length >= 1 && line.confidence >= 25) {
            const g = line.bbox;
            out.push({ id: `${slot}-text-${n++}`, slot, kind: "text", box: { x: g.x0, y: g.y0, w: g.x1 - g.x0, h: g.y1 - g.y0 }, label: "글자", likely: false, generic: true });
          }
          continue;
        }
        // 줄에 배경 잡음이 섞이면 줄 전체 신뢰도가 낮게 나온다. 모양이 뚜렷한 것(번호·이메일 등)은 그대로 찾고,
        // 이름처럼 애매한 것만 신뢰도가 낮으면 버린다.
        if (!kind.likely && line.confidence < 40) continue;
        // 같은 줄이 여러 조각으로 읽히는 일이 많다(예: 번호 앞부분만 한 줄로 잡힘). 같은 높이에서 가까이 붙은 조각은 한 상자로 합친다.
        let { x0, y0, x1, y1 } = line.bbox;
        for (const o of all) {
          const overlap = Math.min(y1, o.y1) - Math.max(y0, o.y0);
          const small = Math.min(y1 - y0, o.y1 - o.y0);
          const gap = Math.max(o.x0 - x1, x0 - o.x1, 0);
          if (overlap >= small * 0.3 && gap <= Math.max(y1 - y0, o.y1 - o.y0) * 2) {
            x0 = Math.min(x0, o.x0);
            y0 = Math.min(y0, o.y0);
            x1 = Math.max(x1, o.x1);
            y1 = Math.max(y1, o.y1);
          }
        }
        out.push({
          id: `${slot}-text-${n++}`,
          slot,
          kind: "text",
          box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
          label: kind.label,
          likely: kind.likely,
        });
      }
    }
  }
  return out;
}

/** 인식 박스는 눈·코·입 위주라 이마와 턱이 잘린다. 가로세로 1.4배로 키워 이마부터 턱까지 덮는다. */
export const FACE_GROW = 1.4;

function growBox(b: Box, k: number, maxW: number, maxH: number): Box {
  const w = b.w * k;
  const h = b.h * k;
  const x = Math.max(0, b.x - (w - b.w) / 2);
  const y = Math.max(0, b.y - (h - b.h) / 2);
  return { x, y, w: Math.min(maxW - x, w), h: Math.min(maxH - y, h) };
}

export type MaskRegion = { kind: "face" | "text"; box: Box };

// 상자 흐림(box blur)을 가로·세로로 한 번씩 적용한다(가장자리는 끝 픽셀을 늘려서 채운다). 세 번 반복하면 가우시안 흐림과 비슷해진다.
// iOS Safari는 canvas의 blur 필터를 쓸 수 없어서 픽셀을 직접 계산한다.
function boxBlurPass(src: Uint8ClampedArray, dst: Uint8ClampedArray, w: number, h: number, r: number, horizontal: boolean) {
  const len = horizontal ? w : h;
  const lines = horizontal ? h : w;
  const stride = horizontal ? 4 : w * 4;
  const lineStep = horizontal ? w * 4 : 4;
  const size = 2 * r + 1;
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep;
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[base + Math.min(len - 1, Math.max(0, k)) * stride + c];
      for (let i = 0; i < len; i++) {
        dst[base + i * stride + c] = sum / size;
        const out = Math.max(0, i - r);
        const inn = Math.min(len - 1, i + r + 1);
        sum += src[base + inn * stride + c] - src[base + out * stride + c];
      }
    }
  }
}

function blurPixels(data: Uint8ClampedArray, w: number, h: number, r: number): Uint8ClampedArray {
  const a = new Uint8ClampedArray(data);
  const b = new Uint8ClampedArray(data.length);
  for (let i = 0; i < 3; i++) {
    boxBlurPass(a, b, w, h, r, true);
    boxBlurPass(b, a, w, h, r, false);
  }
  return a;
}

// 영역들을 진짜로 흐리게(블러) 가린다. scale은 미리보기처럼 줄인 사진에 그릴 때의 배율이다(영역 좌표는 원본 사진 기준).
// 영역 안은 글자·얼굴을 알아볼 수 없을 만큼 흐리게 하고, 둘레는 서서히 원래 사진으로 이어져 경계가 보이지 않는다.
// 얼굴은 테두리 없는 타원으로, 글자는 줄 모양의 상자로 이어진다.
export function maskRegions(canvas: HTMLCanvasElement, regions: MaskRegion[], scale = 1) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  for (const reg of regions) {
    const b = { x: reg.box.x * scale, y: reg.box.y * scale, w: reg.box.w * scale, h: reg.box.h * scale };
    const face = reg.kind === "face";
    // 인식된 영역은 글자 줄에 딱 맞게 작게 잡히는 일이 많아, 위아래·옆으로 넉넉히 넓혀 글자 끝이 남지 않게 한다.
    // 흐릿하거나 비스듬히 찍힌 글자는 인식된 상자가 아주 얇게 나온다. 사진 크기에 비례한 최소 높이를 둬서 흐림이 너무 약해지지 않게 한다.
    const shortSide = face ? Math.min(b.w, b.h) : Math.max(Math.min(b.w, b.h), 0.016 * Math.max(canvas.width, canvas.height));
    const padX = face ? 0 : Math.max(b.w * 0.08, shortSide * 0.9);
    const padY = face ? 0 : shortSide * 0.9;
    const feather = face ? Math.max(8, Math.round(shortSide * 0.35)) : Math.max(12 * scale, Math.round(shortSide * 1.3));
    // 흐린 조각이 놓일 전체 영역(안쪽 + 서서히 이어지는 둘레)
    const x0 = Math.max(0, Math.floor(b.x - padX - feather));
    const y0 = Math.max(0, Math.floor(b.y - padY - feather));
    const x1 = Math.min(canvas.width, Math.ceil(b.x + b.w + padX + feather));
    const y1 = Math.min(canvas.height, Math.ceil(b.y + b.h + padY + feather));
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) continue;
    // 안쪽(완전히 흐린 곳)의 경계
    const ix0 = b.x - padX, iy0 = b.y - padY, ix1 = b.x + b.w + padX, iy1 = b.y + b.h + padY;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = Math.max(1, b.w / 2), ry = Math.max(1, b.h / 2);

    const orig = ctx.getImageData(x0, y0, w, h);
    // 글자 줄(또는 얼굴)의 크기만큼 크게 번지게 해서 알아볼 수 없게 한다.
    const r = Math.min(120, Math.max(face ? 6 : 14 * scale, Math.round(shortSide * (face ? 0.35 : 1.0))));
    const blurred = blurPixels(orig.data, w, h, Math.round(r));
    const o = orig.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // 안쪽 경계에서 얼마나 떨어졌는지(안쪽이면 0)로 섞는 비율을 정한다. 부드러운 곡선(smoothstep)으로 서서히 줄인다.
        const px = x0 + x + 0.5, py = y0 + y + 0.5;
        let dist: number;
        if (face) dist = Math.max(0, Math.hypot((px - cx) / rx, (py - cy) / ry) - 1) * Math.max(rx, ry);
        else dist = Math.hypot(Math.max(ix0 - px, 0, px - ix1), Math.max(iy0 - py, 0, py - iy1));
        const t = Math.min(1, dist / feather);
        const a = 1 - t * t * (3 - 2 * t);
        if (a <= 0) continue;
        const i = (y * w + x) * 4;
        // 흐려진 곳이 혼자 매끈하면 붙여 넣은 것처럼 보여서, 사진에 원래 있는 잔 알갱이와 비슷한 아주 약한 잡음을 얹는다.
        const grain = (Math.random() - 0.5) * 6 * a;
        o[i] = o[i] + (blurred[i] - o[i]) * a + grain;
        o[i + 1] = o[i + 1] + (blurred[i + 1] - o[i + 1]) * a + grain;
        o[i + 2] = o[i + 2] + (blurred[i + 2] - o[i + 2]) * a + grain;
      }
    }
    ctx.putImageData(orig, x0, y0);
  }
}

// 지정한 영역들을 가린 새 사진(JPEG 데이터 주소)을 만든다. 원본 주소는 바꾸지 않는다.
export async function applyMosaic(src: string, regions: MaskRegion[]): Promise<string> {
  const img = await loadImage(src);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("가리기를 처리하지 못했어요.");
  ctx.drawImage(img, 0, 0);
  maskRegions(canvas, regions);
  return canvas.toDataURL("image/jpeg", 0.92);
}
