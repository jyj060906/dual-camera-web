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
      minDetectionConfidence: 0.5,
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
    const res = det.detect(img);
    res.detections.forEach((d, i) => {
      const b = d.boundingBox;
      if (!b) return;
      out.push({
        id: `${slot}-face-${i}`,
        slot,
        kind: "face",
        box: growBox({ x: b.originX, y: b.originY, w: b.width, h: b.height }, FACE_GROW, img.naturalWidth, img.naturalHeight),
        label: "얼굴",
        likely: false,
      });
    });
  }

  onStep?.("text");
  const worker = await getOcrWorker();
  const { data } = await worker.recognize(img.src, {}, { blocks: true });
  let n = 0;
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        const kind = classifyText(line.text);
        if (!kind) continue;
        // 줄에 배경 잡음이 섞이면 줄 전체 신뢰도가 낮게 나온다. 모양이 뚜렷한 것(번호·이메일 등)은 그대로 찾고,
        // 이름처럼 애매한 것만 신뢰도가 낮으면 버린다.
        if (!kind.likely && line.confidence < 60) continue;
        const { x0, y0, x1, y1 } = line.bbox;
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

// 얼굴은 테두리 없는 타원 블러로, 글자는 모자이크로 가린다. scale은 미리보기처럼 줄인 사진에 그릴 때의 배율이다.
// 사진을 줄였다 키우는 방식으로 흐리게 해서 ctx.filter(사파리 미지원)를 쓰지 않는다.
export function maskRegions(canvas: HTMLCanvasElement, regions: MaskRegion[], scale = 1) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  for (const r of regions) {
    const b = r.box;
    if (r.kind === "face") {
      // 타원이 가장자리로 부드럽게 사라질 여백을 더한 영역을 흐리게 만든 뒤, 타원 모양으로 페더 처리해 덮는다.
      const cx = (b.x + b.w / 2) * scale;
      const cy = (b.y + b.h / 2) * scale;
      const rx = (b.w / 2) * scale;
      const ry = (b.h / 2) * scale;
      const x = Math.max(0, Math.floor(cx - rx * 1.25));
      const y = Math.max(0, Math.floor(cy - ry * 1.25));
      const w = Math.min(canvas.width - x, Math.ceil(rx * 2.5));
      const h = Math.min(canvas.height - y, Math.ceil(ry * 2.5));
      if (w <= 2 || h <= 2) continue;
      const blurred = document.createElement("canvas");
      blurred.width = w;
      blurred.height = h;
      const bctx = blurred.getContext("2d");
      if (!bctx) continue;
      // 8칸 정도로 줄였다가 두 단계로 키워 얼굴이 알아볼 수 없고 계단이 안 보이게 한다.
      const tiny = Math.max(3, Math.round(Math.min(w, h) / 24));
      const steps = [Math.max(2, Math.round((tiny * w) / Math.min(w, h))), Math.max(2, Math.round((tiny * h) / Math.min(w, h)))];
      const t1 = document.createElement("canvas");
      t1.width = steps[0];
      t1.height = steps[1];
      t1.getContext("2d")?.drawImage(canvas, x, y, w, h, 0, 0, steps[0], steps[1]);
      const t2 = document.createElement("canvas");
      t2.width = steps[0] * 3;
      t2.height = steps[1] * 3;
      const c2 = t2.getContext("2d");
      if (!c2) continue;
      c2.imageSmoothingQuality = "high";
      c2.drawImage(t1, 0, 0, t2.width, t2.height);
      bctx.imageSmoothingQuality = "high";
      bctx.drawImage(t2, 0, 0, w, h);
      // 가운데는 완전히 흐리고 가장자리로 갈수록 사라지는 타원 마스크
      bctx.globalCompositeOperation = "destination-in";
      bctx.save();
      bctx.translate(cx - x, cy - y);
      bctx.scale(rx, ry);
      const g = bctx.createRadialGradient(0, 0, 0, 0, 0, 1.2);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(0.62, "rgba(0,0,0,1)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      bctx.fillStyle = g;
      bctx.fillRect(-1.3, -1.3, 2.6, 2.6);
      bctx.restore();
      ctx.drawImage(blurred, x, y);
    } else {
      // 인식된 영역이 살짝 작게 잡히는 일이 있어 가장자리를 조금 넓힌다.
      const padX = b.w * 0.15;
      const padY = b.h * 0.15;
      const x = Math.max(0, Math.floor((b.x - padX) * scale));
      const y = Math.max(0, Math.floor((b.y - padY) * scale));
      const w = Math.min(canvas.width - x, Math.ceil((b.w + padX * 2) * scale));
      const h = Math.min(canvas.height - y, Math.ceil((b.h + padY * 2) * scale));
      if (w <= 0 || h <= 0) continue;
      const block = Math.max(6, Math.round(Math.min(w, h) / 6));
      const sw = Math.max(1, Math.round(w / block));
      const sh = Math.max(1, Math.round(h / block));
      const small = document.createElement("canvas");
      small.width = sw;
      small.height = sh;
      small.getContext("2d")?.drawImage(canvas, x, y, w, h, 0, 0, sw, sh);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, sw, sh, x, y, w, h);
      ctx.imageSmoothingEnabled = true;
    }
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
