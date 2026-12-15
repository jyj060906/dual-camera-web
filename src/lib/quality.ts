// 사진 품질 점검: 어두운지(평균 밝기), 흔들렸는지(선명도)를 계산한다. 사진은 기기 밖으로 나가지 않는다.
// 기준값은 처음 값이다. 계획서 4장의 테스트 사진 10장으로 맞춰 가야 한다.

export type Slot = "big" | "small";

export type Quality = {
  /** 평균 밝기 0~255 (사람 눈에 맞춘 가중 평균) */
  brightness: number;
  /** 선명도. 경계선이 또렷할수록 크고, 흔들릴수록 작다. 사진이 어두워서 값이 같이 줄어드는 것은 밝기로 나눠 없앤다. */
  sharpness: number;
};

/** 평균 밝기가 이 값보다 작으면 어둡다고 본다. */
export const DARK_BELOW = 55;
/** 선명도가 이 값보다 작으면 흔들렸다고 본다. */
export const BLUR_BELOW = 250;
/** 밝게 하기로 맞추려는 평균 밝기. */
export const BRIGHT_TARGET = 110;
/** 편집기 밝기 슬라이더의 범위(%). 밝게 하기는 이 안에서만 한다. */
export const BRIGHTNESS_MIN = 50;
export const BRIGHTNESS_MAX = 150;
/** 계산할 때 줄이는 가로 크기. 사진 크기에 상관없이 같은 기준을 쓰려고 고정한다. */
export const ANALYZE_WIDTH = 320;

/** RGBA 픽셀(캔버스 getImageData)에서 밝기와 선명도를 계산한다. */
export function computeQuality(rgba: ArrayLike<number>, w: number, h: number): Quality {
  const gray = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < w * h; i++) {
    const g = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    gray[i] = g;
    sum += g;
  }
  const brightness = sum / (w * h);

  // 라플라시안(상하좌우 이웃과의 차이)의 분산. 경계선이 또렷할수록 값이 크다.
  let lsum = 0;
  let lsq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      lsum += l;
      lsq += l * l;
      n++;
    }
  }
  const mean = lsum / n;
  const variance = lsq / n - mean * mean;
  // 어두운 사진은 경계선의 밝기 차이도 같이 작아진다. 128(중간 밝기) 기준으로 맞춰 어둡기와 흔들림을 따로 판단한다.
  const scale = Math.max(brightness, 20) / 128;
  return { brightness, sharpness: variance / (scale * scale) };
}

export type QualityIssue = "dark" | "blur";

export function issuesOf(q: Quality): QualityIssue[] {
  const out: QualityIssue[] = [];
  if (q.brightness < DARK_BELOW) out.push("dark");
  if (q.sharpness < BLUR_BELOW) out.push("blur");
  return out;
}

/** 어두운 사진을 목표 밝기에 가깝게 하는 편집기 밝기 값(%). 슬라이더 범위를 넘지 않는다. */
export function brightenTo(q: Quality): number {
  const gain = BRIGHT_TARGET / Math.max(q.brightness, 1);
  return Math.round(Math.min(Math.max(100 * gain, 100), BRIGHTNESS_MAX));
}

/** 사진 주소를 받아 밝기와 선명도를 계산한다(브라우저). */
export async function analyzeQuality(src: string): Promise<Quality> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("사진을 불러오지 못했어요."));
    el.src = src;
  });
  const w = Math.min(ANALYZE_WIDTH, img.naturalWidth);
  const h = Math.max(3, Math.round((img.naturalHeight * w) / img.naturalWidth));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("사진을 분석하지 못했어요.");
  ctx.drawImage(img, 0, 0, w, h);
  return computeQuality(ctx.getImageData(0, 0, w, h).data, w, h);
}
