// 사진 속 개인정보 글자 점검. 위치는 인식 도구(Tesseract.js 글자 인식)가 찾는다. 얼굴은 찾거나 가리지 않는다(2026-12-20 제거).
// 사진은 기기 밖으로 나가지 않는다. 인식에 쓰는 모델 파일만 처음 한 번 인터넷에서 내려받는다.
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
  onStep?: (step: "text") => void;
};

export async function scanPhoto({ slot, src, onStep }: ScanOptions): Promise<Region[]> {
  const img = await loadImage(src);
  const out: Region[] = [];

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

// 지정한 영역들에 모자이크를 입힌 새 사진(JPEG 데이터 주소)을 만든다. 원본 주소는 바꾸지 않는다.
export async function applyMosaic(src: string, boxes: Box[]): Promise<string> {
  const img = await loadImage(src);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("모자이크를 처리하지 못했어요.");
  ctx.drawImage(img, 0, 0);

  for (const b of boxes) {
    // 인식된 영역이 살짝 작게 잡히는 일이 있어 가장자리를 조금 넓힌다.
    const padX = b.w * 0.15;
    const padY = b.h * 0.15;
    const x = Math.max(0, Math.floor(b.x - padX));
    const y = Math.max(0, Math.floor(b.y - padY));
    const w = Math.min(canvas.width - x, Math.ceil(b.w + padX * 2));
    const h = Math.min(canvas.height - y, Math.ceil(b.h + padY * 2));
    if (w <= 0 || h <= 0) continue;
    const block = Math.max(8, Math.round(Math.min(w, h) / 6));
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
  return canvas.toDataURL("image/jpeg", 0.92);
}
