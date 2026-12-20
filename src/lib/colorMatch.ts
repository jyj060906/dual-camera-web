// 두 사진의 색감을 분석해 서로 어울리게 맞춘다. 전부 기기 안(브라우저)에서 계산하고, 사진은 밖으로 나가지 않는다.
// 분석: 노출(밝기 분포), 화이트밸런스(무채색에 가까운 픽셀의 색 치우침), 대비, 채도, 인물(피부색 영역)과 배경의 밝기 차이, 빛의 방향·세기.
// 보정: 좋은 쪽 사진을 기준으로 다른 사진의 색온도·노출·대비·채도를 맞춘다. 피부색 영역은 절반만 보정해 부자연스럽게 변하지 않게 한다.
// 사용자가 값을 고르지 않는다. 보정값은 분석 결과에서 자동으로 정해진다.

export type Slot = "big" | "small";
export const SLOT_NAME: Record<Slot, string> = { big: "첫 번째 사진", small: "두 번째 사진" };

export type ColorStats = {
  median: number; // 밝기 중앙값 0~255
  p5: number;
  p95: number;
  spread: number; // p95 - p5: 대비
  clipped: number; // 아주 어둡거나 밝아서 정보가 날아간 픽셀 비율 0~1
  cast: [number, number, number]; // 무채색에 가까운 곳의 평균 색(화이트밸런스 판단)
  castReliable: boolean;
  chroma: number; // 평균 채도 0~1
  skinFrac: number; // 피부색 영역 비율
  subjectLuma: number | null; // 피부색(인물) 영역 평균 밝기
  backgroundLuma: number; // 그 밖(배경) 평균 밝기
  light: { x: number; y: number; strength: number }; // 빛이 오는 쪽(-1 왼쪽 ~ 1 오른쪽, -1 위 ~ 1 아래)과 세기
};

export type MatchParams = {
  gains: [number, number, number]; // 채널별 화이트밸런스 배율
  gamma: number; // <1이면 밝게
  contrast: number;
  saturation: number;
  skinProtect: number; // 피부색 영역에 적용하는 보정 비율(0.5 = 절반)
};

export type SlotReport = { slot: Slot; changes: string[]; unchanged: boolean };
export type MatchReport = {
  reference: Slot;
  referenceReason: string;
  facts: { slot: Slot; text: string }[]; // 분석 결과 한 줄 요약
  slots: SlotReport[];
};

const ANALYZE_WIDTH = 320;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lumaOf = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

// 피부색 범위(YCbCr). 얼굴을 직접 찾지 않고 색만 본다. 값 0이면 피부색이 아니고 1이면 확실한 피부색이다.
function skinWeight(r: number, g: number, b: number): number {
  const y = lumaOf(r, g, b);
  if (y < 40 || y > 245) return 0;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  const inCb = cb >= 77 && cb <= 127;
  const inCr = cr >= 133 && cr <= 173;
  if (inCb && inCr && r > g && r > b) return 1;
  return 0;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("사진을 불러오지 못했어요."));
    img.src = src;
  });
}

export function computeStats(rgba: ArrayLike<number>, w: number, h: number): ColorStats {
  const n = w * h;
  const hist = new Uint32Array(256);
  let clip = 0;
  let nr = 0, ng = 0, nb = 0, nn = 0; // 무채색에 가까운 곳
  let tr = 0, tg = 0, tb = 0, tn = 0; // 극단을 뺀 전체(무채색이 적을 때 쓴다)
  let chromaSum = 0, chromaN = 0;
  let skinN = 0, skinLuma = 0, bgLuma = 0, bgN = 0;
  let left = 0, right = 0, top = 0, bottom = 0, ln = 0, tn2 = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      const l = lumaOf(r, g, b);
      hist[Math.min(255, Math.round(l))]++;
      if (l < 12 || l > 245) clip++;
      if (l >= 25 && l <= 230) {
        tr += r; tg += g; tb += b; tn++;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        chromaSum += mx === 0 ? 0 : (mx - mn) / mx;
        chromaN++;
        if (mx - mn < 38) { nr += r; ng += g; nb += b; nn++; }
      }
      if (skinWeight(r, g, b) > 0) { skinN++; skinLuma += l; } else { bgLuma += l; bgN++; }
      if (x < w / 3) { left += l; ln++; } else if (x >= (2 * w) / 3) right += l;
      if (y < h / 3) { top += l; tn2++; } else if (y >= (2 * h) / 3) bottom += l;
    }
  }
  const pct = (p: number) => {
    let acc = 0;
    const target = n * p;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= target) return v; }
    return 255;
  };
  const castReliable = nn > n * 0.03;
  const cast: [number, number, number] = castReliable
    ? [nr / nn, ng / nn, nb / nn]
    : tn > 0 ? [tr / tn, tg / tn, tb / tn] : [128, 128, 128];
  const meanL = left / Math.max(ln, 1);
  const meanR = right / Math.max(ln, 1);
  const meanT = top / Math.max(tn2, 1);
  const meanB = bottom / Math.max(tn2, 1);
  const lx = (meanR - meanL) / Math.max(meanR + meanL, 1);
  const ly = (meanB - meanT) / Math.max(meanB + meanT, 1);
  return {
    median: pct(0.5),
    p5: pct(0.05),
    p95: pct(0.95),
    spread: Math.max(pct(0.95) - pct(0.05), 1),
    clipped: clip / n,
    cast,
    castReliable,
    chroma: chromaN ? chromaSum / chromaN : 0,
    skinFrac: skinN / n,
    subjectLuma: skinN / n > 0.01 ? skinLuma / skinN : null,
    backgroundLuma: bgN ? bgLuma / bgN : 0,
    light: { x: lx, y: ly, strength: Math.hypot(lx, ly) },
  };
}

export async function analyzePhoto(src: string): Promise<ColorStats> {
  const img = await loadImage(src);
  const w = Math.min(ANALYZE_WIDTH, img.naturalWidth);
  const h = Math.max(3, Math.round((img.naturalHeight * w) / img.naturalWidth));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("사진을 분석하지 못했어요.");
  ctx.drawImage(img, 0, 0, w, h);
  return computeStats(ctx.getImageData(0, 0, w, h).data, w, h);
}

// 노출이 알맞고, 날아간 곳이 적고, 대비가 충분한 사진일수록 점수가 높다. 점수가 높은 사진을 기준으로 삼는다.
function score(s: ColorStats): number {
  return -Math.abs(s.median - 120) / 120 - s.clipped * 3 + Math.min(s.spread, 180) / 360;
}

// 인물이 있으면 인물과 전체의 밝기를 반반 섞어 노출을 판단한다(배경만 밝아 인물이 어두운 사진을 걸러 내려고).
const exposureOf = (s: ColorStats) => (s.subjectLuma === null ? s.median : 0.5 * s.median + 0.5 * s.subjectLuma);

export function computeParams(ref: ColorStats, tgt: ColorStats): MatchParams {
  // 조명 방향이 많이 다르면 색·밝기를 완전히 맞추기 어렵다. 그만큼 보정을 약하게 한다.
  const lightGap = Math.hypot(ref.light.x - tgt.light.x, ref.light.y - tgt.light.y);
  const soften = 1 - 0.3 * clamp(lightGap * 2, 0, 1);

  // 화이트밸런스: 두 사진의 무채색 치우침 비율. 밝기는 변하지 않게 정규화한다.
  const castStrength = (ref.castReliable && tgt.castReliable ? 0.75 : 0.4) * soften;
  const raw = [0, 1, 2].map((c) => clamp(ref.cast[c] / Math.max(tgt.cast[c], 1), 0.8, 1.25));
  const norm = lumaOf(raw[0], raw[1], raw[2]);
  const gains = raw.map((g) => 1 + (g / norm - 1) * castStrength) as [number, number, number];

  // 노출: 중간 밝기를 기준 사진에 맞추는 감마. 밝은 곳이 날아가지 않게 곱셈 대신 감마를 쓴다.
  const rm = clamp(exposureOf(ref), 20, 235) / 255;
  const tm = clamp(exposureOf(tgt), 20, 235) / 255;
  const gammaRaw = clamp(Math.log(rm) / Math.log(tm), 0.7, 1.4);
  const gamma = 1 + (gammaRaw - 1) * 0.85 * soften;

  const contrast = 1 + (clamp(ref.spread / tgt.spread, 0.85, 1.2) - 1) * 0.8;
  const saturation = 1 + (clamp((ref.chroma + 0.02) / (tgt.chroma + 0.02), 0.8, 1.25) - 1) * 0.8;
  return { gains, gamma, contrast, saturation, skinProtect: 0.5 };
}

const isIdentity = (p: MatchParams) =>
  Math.abs(p.gamma - 1) < 0.03 &&
  Math.abs(p.contrast - 1) < 0.03 &&
  Math.abs(p.saturation - 1) < 0.04 &&
  p.gains.every((g) => Math.abs(g - 1) < 0.02);

// 보정을 사진 전체(원래 크기)에 적용한 새 사진(JPEG 데이터 주소)을 만든다. 원본 주소는 바꾸지 않는다.
export async function applyParams(src: string, p: MatchParams): Promise<string> {
  const img = await loadImage(src);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("사진을 처리하지 못했어요.");
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = data.data;
  // 감마는 256칸 표로 미리 계산해 두면 빠르다.
  const lut = new Uint8ClampedArray(256);
  const MID = 118;
  for (let v = 0; v < 256; v++) {
    let x = 255 * Math.pow(v / 255, p.gamma);
    x = MID + (x - MID) * p.contrast;
    lut[v] = x;
  }
  const lutSkin = new Uint8ClampedArray(256);
  const g2 = 1 + (p.gamma - 1) * p.skinProtect;
  const c2 = 1 + (p.contrast - 1) * p.skinProtect;
  for (let v = 0; v < 256; v++) lutSkin[v] = MID + (255 * Math.pow(v / 255, g2) - MID) * c2;
  for (let i = 0; i < d.length; i += 4) {
    const r0 = d[i], g0 = d[i + 1], b0 = d[i + 2];
    const skin = skinWeight(r0, g0, b0) > 0;
    const k = skin ? p.skinProtect : 1;
    const table = skin ? lutSkin : lut;
    const r = table[clamp(r0 * (1 + (p.gains[0] - 1) * k), 0, 255) | 0];
    const g = table[clamp(g0 * (1 + (p.gains[1] - 1) * k), 0, 255) | 0];
    const b = table[clamp(b0 * (1 + (p.gains[2] - 1) * k), 0, 255) | 0];
    const y = lumaOf(r, g, b);
    const s = 1 + (p.saturation - 1) * k;
    d[i] = y + (r - y) * s;
    d[i + 1] = y + (g - y) * s;
    d[i + 2] = y + (b - y) * s;
  }
  ctx.putImageData(data, 0, 0);
  return canvas.toDataURL("image/jpeg", 0.95);
}

function describe(p: MatchParams, tgt: ColorStats): string[] {
  const out: string[] = [];
  const newMed = 255 * Math.pow(clamp(tgt.median, 1, 254) / 255, p.gamma);
  const dm = Math.round(((newMed - tgt.median) / 255) * 100);
  if (Math.abs(dm) >= 2) out.push(`밝기 ${dm > 0 ? "+" : ""}${dm}%`);
  const warm = p.gains[0] / p.gains[2];
  if (warm > 1.02) out.push("색온도를 따뜻하게");
  else if (warm < 0.98) out.push("색온도를 차갑게");
  if (Math.abs(p.contrast - 1) >= 0.03) out.push(`대비 ${p.contrast > 1 ? "+" : ""}${Math.round((p.contrast - 1) * 100)}%`);
  if (Math.abs(p.saturation - 1) >= 0.04) out.push(`채도 ${p.saturation > 1 ? "+" : ""}${Math.round((p.saturation - 1) * 100)}%`);
  return out;
}

function factLine(s: ColorStats): string {
  const expo = s.median < 85 ? "어두운 편" : s.median > 165 ? "밝은 편" : "노출 알맞음";
  const warmth = !s.castReliable ? "" : s.cast[0] / Math.max(s.cast[2], 1) > 1.08 ? " · 따뜻한 색" : s.cast[0] / Math.max(s.cast[2], 1) < 0.93 ? " · 차가운 색" : " · 중립적인 색";
  const gap = s.subjectLuma === null ? "" : s.subjectLuma < s.backgroundLuma - 30 ? " · 인물이 배경보다 어두움" : s.subjectLuma > s.backgroundLuma + 30 ? " · 인물이 배경보다 밝음" : "";
  const dir = s.light.strength < 0.12 ? "" : ` · 빛이 ${Math.abs(s.light.x) >= Math.abs(s.light.y) ? (s.light.x > 0 ? "오른쪽" : "왼쪽") : s.light.y > 0 ? "아래" : "위"}쪽에서 강함`;
  return `${expo}${warmth}${gap}${dir}`;
}

export type MatchResult = {
  report: MatchReport;
  matched: Record<Slot, string>; // 보정한 사진(보정이 필요 없으면 처음 사진 그대로)
  changed: boolean; // 실제로 바뀐 사진이 있는지
};

// 두 사진을 따로 분석해 기준 사진을 고르고, 다른 사진을 기준에 맞춰 자동으로 보정한다.
export async function matchPhotos(photos: Record<Slot, string>): Promise<MatchResult> {
  const [sb, ss] = await Promise.all([analyzePhoto(photos.big), analyzePhoto(photos.small)]);
  const stats: Record<Slot, ColorStats> = { big: sb, small: ss };
  const reference: Slot = score(sb) >= score(ss) ? "big" : "small";
  const other: Slot = reference === "big" ? "small" : "big";
  const refStats = stats[reference];
  const params = computeParams(refStats, stats[other]);
  const matched: Record<Slot, string> = { ...photos };
  const same = isIdentity(params);
  if (!same) matched[other] = await applyParams(photos[other], params);
  const report: MatchReport = {
    reference,
    referenceReason: `노출·대비가 더 안정적이에요 (밝기 ${Math.round(refStats.median)}, 대비 ${Math.round(refStats.spread)})`,
    facts: (["big", "small"] as Slot[]).map((slot) => ({ slot, text: factLine(stats[slot]) })),
    slots: [
      { slot: reference, changes: [], unchanged: true },
      { slot: other, changes: same ? [] : describe(params, stats[other]), unchanged: same },
    ],
  };
  return { report, matched, changed: !same };
}
