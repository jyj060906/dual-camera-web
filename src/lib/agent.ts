// 사진 점검·수정 에이전트 (기획서 2-2).
// 역할 나누기: 위치는 인식 도구(privacy.ts)가 찾고, "어떤 작업을 할지"만 AI(Claude)가 고른다.
// AI가 못 쓰는 상황(키 없음, 네트워크 오류)에서는 같은 입력으로 규칙이 고르고, 기록에 그렇게 남긴다.
// 사진은 서버로 보내지 않는다. 서버에는 숫자와 "얼굴/글자 종류" 같은 설명만 간다.
import { getSupabase } from "./supabase";
import { BLUR_BELOW, BRIGHTNESS_MAX, BRIGHT_TARGET, DARK_BELOW, computeQuality, type Quality } from "./quality";
import { maskRegions, type MaskRegion } from "./privacy";

export type Slot = "big" | "small";
export const MAX_ATTEMPTS = 3;

export type RegionInfo = { id: string; slot: Slot; kind: "face" | "text"; label: string; likely: boolean };
export type Rgb = [number, number, number];

/** 지금까지 적용한 수정. 재확인은 이 수정을 적용한 상태로 다시 잰다. */
export type Fixes = {
  /** 편집기 밝기 값(%). 100이면 그대로. 150이 한계다. */
  brightness: Record<Slot, number>;
  /** 밝기 곡선(감마) 올리기. 1이면 그대로. 사진 픽셀을 직접 바꾼다. */
  gamma: Record<Slot, number>;
  /** 색 채널 배율. 1이면 그대로. 사진 픽셀을 직접 바꾼다. */
  rgbGain: Record<Slot, Rgb>;
  /** 가리기로 정한 영역 */
  masked: string[];
  /** 색감 맞추기에서 고친 쪽 사진(다른 쪽을 기준으로 삼는다). */
  colorTarget: Slot;
};
export const noFixes = (): Fixes => ({
  brightness: { big: 100, small: 100 },
  gamma: { big: 1, small: 1 },
  rgbGain: { big: [1, 1, 1], small: [1, 1, 1] },
  masked: [],
  colorTarget: "small",
});

export type Measure = {
  quality: Record<Slot, Quality>;
  color: Record<Slot, Rgb>;
};

export type Issue =
  | { type: "privacy"; regionId: string; slot: Slot; label: string; likely: boolean }
  | { type: "dark"; slot: Slot; brightness: number }
  | { type: "blur"; slot: Slot; sharpness: number }
  | { type: "color_mismatch"; brightnessDiff: number; warmthDiff: number };

export type ActionType = "mosaic" | "brighten" | "lift_shadows" | "match_color" | "retake" | "ask_user";
export type Action = { type: ActionType; slot?: Slot; regionId?: string; reason: string };

// 흔들림 기준값처럼 이 값들도 처음 값이다. 테스트 사진 10장으로 맞춰 가야 한다.
const COLOR_BRIGHTNESS_DIFF = 30; // 앞·뒤 사진 평균 밝기 차이(0~255)
const COLOR_WARMTH_DIFF = 0.15; // (빨강÷파랑) 비율의 차이
const GAIN_LIMIT: [number, number] = [0.6, 1.6];
const GAMMA_LIMIT: [number, number] = [0.6, 2.2];
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** 밝히려는 목표 평균 밝기: 다른 사진이 어둡지 않으면 그 사진의 평균 밝기, 아니면 기본 목표. */
function targetBrightness(slot: Slot, m: Measure): number {
  const o = m.quality[slot === "big" ? "small" : "big"].brightness;
  return o >= DARK_BELOW ? clamp(o, DARK_BELOW + 15, 170) : BRIGHT_TARGET;
}

export const warmth = (c: Rgb) => c[0] / Math.max(c[2], 1);
const lum = (c: Rgb) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

/** 점검: 지금 수정 상태에서 남은 문제를 찾는다. 모자이크로 처리한 영역은 문제에서 뺀다. */
export function inspect(regions: RegionInfo[], m: Measure, fixes: Fixes): Issue[] {
  const out: Issue[] = [];
  for (const r of regions) {
    if (fixes.masked.includes(r.id)) continue;
    out.push({ type: "privacy", regionId: r.id, slot: r.slot, label: r.label, likely: r.likely });
  }
  for (const slot of ["big", "small"] as Slot[]) {
    if (m.quality[slot].brightness < DARK_BELOW) out.push({ type: "dark", slot, brightness: Math.round(m.quality[slot].brightness) });
    // 흔들림은 고칠 수 없다. 밝기를 올려도 선명도 값은 그대로라서 한 번만 알린다.
    if (m.quality[slot].sharpness < BLUR_BELOW) out.push({ type: "blur", slot, sharpness: Math.round(m.quality[slot].sharpness) });
  }
  const bd = Math.abs(lum(m.color.big) - lum(m.color.small));
  const wd = Math.abs(warmth(m.color.big) - warmth(m.color.small));
  if (bd > COLOR_BRIGHTNESS_DIFF || wd > COLOR_WARMTH_DIFF) {
    out.push({ type: "color_mismatch", brightnessDiff: Math.round(bd), warmthDiff: Number(wd.toFixed(2)) });
  }
  return out;
}

export type Attempt = {
  n: number;
  /** 점검에서 본 것 */
  saw: Issue[];
  /** 고른 작업과 이유 */
  actions: Action[];
  /** 누가 골랐는지: AI(Claude) 또는 규칙 */
  source: "claude" | "rules";
  /** 수정 후 재확인에서 남은 문제 수 */
  remaining: number;
};

export type AgentResult = {
  /** 처음 점검에서 찾은 문제와 그때 잰 값(수정 전) */
  initial: Issue[];
  measure0: Measure;
  attempts: Attempt[];
  fixes: Fixes;
  /** 에이전트가 끝내 못 고치거나 사용자에게 물어야 하는 문제 */
  open: Issue[];
  /** 3회를 다 써도 해결되지 않았는지 */
  gaveUp: boolean;
  source: "claude" | "rules" | "none";
};

// ---------- 규칙: AI를 못 쓸 때, 그리고 AI의 답을 거를 때 쓴다 ----------

/** 재시도 횟수(attempt)에 따라 다른 방법을 쓴다. 어두움은 1회차에 밝기, 2회차에 어두운 부분 올리기. */
export function rulePlan(issues: Issue[], attempt: number, fixes: Fixes): Action[] {
  const out: Action[] = [];
  for (const i of issues) {
    if (i.type === "privacy") {
      out.push(
        i.likely
          ? { type: "mosaic", slot: i.slot, regionId: i.regionId, reason: `${i.label}은(는) 개인정보일 가능성이 커서 가려요.` }
          : { type: "ask_user", slot: i.slot, regionId: i.regionId, reason: `${i.label}은(는) 개인정보인지 확실하지 않아 사용자에게 물어요.` },
      );
    } else if (i.type === "dark") {
      if (fixes.gamma[i.slot] < 2.15) {
        out.push({ type: "brighten", slot: i.slot, reason: `평균 밝기가 ${i.brightness}/255로 어두워서 다른 사진의 밝기에 맞춰 밝기 곡선(감마)을 올려요.` });
      } else if (fixes.brightness[i.slot] < BRIGHTNESS_MAX) {
        out.push({ type: "lift_shadows", slot: i.slot, reason: `곡선만으로는 부족해서(${i.brightness}/255) 밝기 값을 한 번 더 올려요.` });
      }
    } else if (i.type === "blur") {
      out.push({ type: "retake", slot: i.slot, reason: `선명도 ${i.sharpness}로 흔들렸어요. 흔들림은 고칠 수 없어서 다시 찍기를 권해요.` });
    } else if (i.type === "color_mismatch") {
      out.push({ type: "match_color", reason: `앞·뒤 사진의 밝기 차이 ${i.brightnessDiff}, 색 온도 차이 ${i.warmthDiff}라서 두 사진의 밝기와 색 온도를 비슷하게 맞춰요.` });
    }
  }
  return out;
}

/** AI가 고른 작업이 지금 문제와 맞는지 거른다. 위치(regionId)는 인식 도구가 준 것만 쓴다. */
export function sanitize(actions: unknown, issues: Issue[]): Action[] {
  if (!Array.isArray(actions)) return [];
  const out: Action[] = [];
  for (const a of actions) {
    if (!a || typeof a !== "object") continue;
    const { type, slot, regionId, reason } = a as Record<string, unknown>;
    const why = typeof reason === "string" ? reason.slice(0, 200) : "";
    if (!why) continue;
    const s = slot === "big" || slot === "small" ? (slot as Slot) : undefined;
    switch (type) {
      case "mosaic":
      case "ask_user": {
        const hit = issues.find((i) => i.type === "privacy" && i.regionId === regionId);
        if (!hit || hit.type !== "privacy") break;
        // 개인정보인지 확실하지 않은 영역은 AI가 가리라고 해도 사용자에게 묻는다(기획서 2-2).
        out.push({ type: hit.likely && type === "mosaic" ? "mosaic" : "ask_user", slot: hit.slot, regionId: hit.regionId, reason: why });
        break;
      }
      case "brighten":
      case "lift_shadows":
        if (s && issues.some((i) => i.type === "dark" && i.slot === s)) out.push({ type, slot: s, reason: why });
        break;
      case "retake":
        if (s && issues.some((i) => i.type === "blur" && i.slot === s)) out.push({ type: "retake", slot: s, reason: why });
        break;
      case "match_color":
        if (issues.some((i) => i.type === "color_mismatch")) out.push({ type: "match_color", reason: why });
        break;
    }
  }
  return out;
}

/** 고른 작업을 수정 상태에 반영한다. 반영 방법은 코드가 정한다(AI는 정하지 않는다). */
export function applyActions(actions: Action[], fixes: Fixes, m: Measure): Fixes {
  const next: Fixes = JSON.parse(JSON.stringify(fixes));
  for (const a of actions) {
    if (a.type === "mosaic" && a.regionId && !next.masked.includes(a.regionId)) next.masked.push(a.regionId);
    if (a.type === "brighten" && a.slot) {
      // 다른 사진의 평균 밝기를 목표로, 밝기 곡선(감마)을 올린다. 어두운 부분이 더 많이 올라가고 밝은 부분은 덜 올라간다.
      const cur = clamp(m.quality[a.slot].brightness, 1, 254) / 255;
      const g = Math.log(cur) / Math.log(targetBrightness(a.slot, m) / 255);
      next.gamma[a.slot] = clamp(next.gamma[a.slot] * g, 1, GAMMA_LIMIT[1]);
    }
    if (a.type === "lift_shadows" && a.slot) {
      // 곡선이 한계에 닿았을 때 쓰는 두 번째 방법: 편집기 밝기 값을 목표까지 올린다(150%가 한계).
      const gain = targetBrightness(a.slot, m) / Math.max(m.quality[a.slot].brightness, 1);
      next.brightness[a.slot] = Math.round(clamp(next.brightness[a.slot] * gain, 100, BRIGHTNESS_MAX));
    }
    if (a.type === "match_color") {
      // 손대지 않은 사진(없으면 첫 번째)을 기준으로, 다른 사진의 밝기는 곡선으로, 색 온도는 색 채널 배율로 비슷하게 맞춘다.
      const touched = (sl: Slot) => next.gamma[sl] !== 1 || next.brightness[sl] !== 100;
      const ref: Slot = touched("big") && !touched("small") ? "small" : "big";
      const tgt: Slot = ref === "big" ? "small" : "big";
      const rc = m.color[ref];
      const tc = m.color[tgt];
      const g = Math.log(clamp(lum(tc), 1, 254) / 255) / Math.log(clamp(lum(rc), 1, 254) / 255);
      const newG = clamp(next.gamma[tgt] * g, GAMMA_LIMIT[0], GAMMA_LIMIT[1]);
      const eff = newG / next.gamma[tgt];
      // 곡선을 적용한 뒤의 색을 어림해서, 밝기를 뺀 색의 비율(색 온도)을 기준 사진과 같게 한다.
      const est = tc.map((v) => 255 * Math.pow(clamp(v, 0.5, 255) / 255, 1 / eff)) as Rgb;
      const cur = next.rgbGain[tgt];
      next.rgbGain[tgt] = [0, 1, 2].map((k) => clamp(cur[k] * (rc[k] / lum(rc) / (est[k] / lum(est))), GAIN_LIMIT[0], GAIN_LIMIT[1])) as Rgb;
      next.gamma[tgt] = newG;
      next.colorTarget = tgt;
    }
  }
  return next;
}

// ---------- 서버(Claude) 호출 ----------

async function askClaude(issues: Issue[], attempt: number, history: Attempt[]): Promise<Action[] | null> {
  try {
    const { data } = await getSupabase().auth.getSession();
    const token = data.session?.access_token;
    if (!token) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({
        attempt,
        issues,
        history: history.map((h) => ({ n: h.n, actions: h.actions.map((a) => ({ type: a.type, slot: a.slot })), remaining: h.remaining })),
      }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const body = (await res.json()) as { actions?: unknown };
    return sanitize(body.actions, issues);
  } catch {
    return null;
  }
}

export type Env = {
  regions: RegionInfo[];
  /** 지금 수정 상태에서 밝기·선명도·평균 색을 다시 잰다. */
  measure: (fixes: Fixes) => Promise<Measure>;
  onStep?: (text: string) => void;
};

/** 에이전트 한 판: 점검 → 작업 선택 → 수정 → 재확인. 문제가 남으면 다른 방법으로 최대 3회까지 다시 한다. */
export async function runAgent(env: Env): Promise<AgentResult> {
  let fixes = noFixes();
  const attempts: Attempt[] = [];
  let used: "claude" | "rules" | "none" = "none";
  let m = await env.measure(fixes);
  const measure0 = m;
  let issues = inspect(env.regions, m, fixes);
  const initial = issues;
  let gaveUp = false;

  for (let n = 1; n <= MAX_ATTEMPTS && issues.length > 0; n++) {
    env.onStep?.(`${n}번째 판단 중 (최대 ${MAX_ATTEMPTS}회)`);
    // 이번 회차에 고칠 수 있는 문제만 AI에게 묻는다(흔들림·사용자에게 묻기는 한 번만 정한다).
    const fresh = issues.filter((i) => !(i.type === "blur" && attempts.some((a) => a.actions.some((x) => x.type === "retake" && x.slot === i.slot))));
    const privacyAsked = new Set(attempts.flatMap((a) => a.actions.filter((x) => x.type === "ask_user").map((x) => x.regionId)));
    const todo = fresh.filter((i) => !(i.type === "privacy" && privacyAsked.has(i.regionId)));
    if (todo.length === 0) break;
    let actions = await askClaude(todo, n, attempts);
    let source: "claude" | "rules" = "claude";
    if (actions === null) {
      actions = rulePlan(todo, n, fixes);
      source = "rules";
    } else {
      // AI가 빠뜨린 개인정보 영역은 규칙이 채운다(가려야 할 것을 놓치지 않기 위해).
      for (const r of rulePlan(todo, n, fixes)) {
        if ((r.type === "mosaic" || r.type === "ask_user") && !actions.some((x) => x.regionId === r.regionId)) {
          actions.push({ ...r, reason: `${r.reason} (AI 답에 없어 규칙으로 채움)` });
        }
      }
    }
    // 밝기 곡선을 올리는 중이면 색 맞추기는 다음 시도로 미룬다(곡선이 바뀐 뒤의 색에 맞춰야 정확하다).
    if (actions.some((a) => a.type === "brighten")) actions = actions.filter((a) => a.type !== "match_color");
    used = used === "rules" ? "rules" : source;
    fixes = applyActions(actions, fixes, m);
    m = await env.measure(fixes);
    const after = inspect(env.regions, m, fixes);
    const open = after.filter((i) => i.type !== "blur" && !(i.type === "privacy" && !i.likely));
    attempts.push({ n, saw: todo, actions, source, remaining: open.length });
    issues = after;
    // 고칠 수 있는 문제가 다 풀렸으면 끝낸다. 흔들림·애매한 개인정보는 사용자 몫이라 더 돌리지 않는다.
    if (open.length === 0) break;
    if (n === MAX_ATTEMPTS) gaveUp = true;
  }

  return { initial, measure0, attempts, fixes, open: issues, gaveUp, source: used };
}

// ---------- 사진 처리(브라우저) ----------

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("사진을 불러오지 못했어요."));
    el.src = src;
  });
}

/** 픽셀에 밝기 곡선·색 배율·밝기 배율을 이 순서로 적용한다(제자리에서 바꾼다). */
export function adjustPixels(rgba: Uint8ClampedArray, o: { rgbGain: Rgb; gamma: number; brightness: number }) {
  const lut = [0, 1, 2].map((k) => {
    const t = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) {
      // 밝기 곡선(감마) → 색 채널 배율 → 밝기 순서. 배율이 곡선 뒤에 적용되어야 색 온도가 의도한 만큼 바뀐다.
      t[v] = Math.round(Math.min(255, 255 * Math.pow(v / 255, 1 / o.gamma) * o.rgbGain[k]) * (o.brightness / 100));
    }
    return t;
  });
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = lut[0][rgba[i]];
    rgba[i + 1] = lut[1][rgba[i + 1]];
    rgba[i + 2] = lut[2][rgba[i + 2]];
  }
}

const ANALYZE_W = 320;

/** 지금 수정 상태에서 두 사진의 밝기·선명도·평균 색을 잰다. 편집기 밝기(%)도 적용해 본다. */
export async function measureWith(photos: Record<Slot, string>, fixes: Fixes): Promise<Measure> {
  const quality = {} as Record<Slot, Quality>;
  const color = {} as Record<Slot, Rgb>;
  for (const slot of ["big", "small"] as Slot[]) {
    const img = await loadImage(photos[slot]);
    const w = Math.min(ANALYZE_W, img.naturalWidth);
    const h = Math.max(3, Math.round((img.naturalHeight * w) / img.naturalWidth));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("사진을 분석하지 못했어요.");
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h);
    adjustPixels(d.data, { rgbGain: fixes.rgbGain[slot], gamma: fixes.gamma[slot], brightness: fixes.brightness[slot] });
    quality[slot] = computeQuality(d.data, w, h);
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.data.length; i += 4) {
      r += d.data[i];
      g += d.data[i + 1];
      b += d.data[i + 2];
    }
    const n = w * h;
    color[slot] = [r / n, g / n, b / n];
  }
  return { quality, color };
}

/** 에이전트가 사진 픽셀을 직접 바꿔야 하는지(색 맞추기·어두운 부분 올리기). 밝기(%)는 편집기 값으로 넘긴다. */
export const needsPixelFix = (fixes: Fixes, slot: Slot) =>
  fixes.gamma[slot] !== 1 || fixes.rgbGain[slot].some((g) => Math.abs(g - 1) > 0.005);

/** 색·감마 수정을 넣은 새 사진(JPEG 데이터 주소). 고칠 게 없으면 그대로 돌려준다. */
export async function applyPixelFixes(src: string, fixes: Fixes, slot: Slot): Promise<string> {
  if (!needsPixelFix(fixes, slot)) return src;
  const img = await loadImage(src);
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("사진을 고치지 못했어요.");
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  adjustPixels(d.data, { rgbGain: fixes.rgbGain[slot], gamma: fixes.gamma[slot], brightness: 100 });
  ctx.putImageData(d, 0, 0);
  return c.toDataURL("image/jpeg", 0.92);
}

/** 전·후 비교용 미리보기: 색·감마·밝기(%)와 가리기를 모두 적용한 작은 사진. 저장될 사진과 같은 방식으로 그린다. */
export async function previewFixed(
  src: string,
  o: { rgbGain: Rgb; gamma: number; brightness: number; regions: MaskRegion[] },
): Promise<string> {
  const img = await loadImage(src);
  const scale = Math.min(1, 480 / img.naturalWidth);
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("미리보기를 만들지 못했어요.");
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h);
  adjustPixels(d.data, o);
  ctx.putImageData(d, 0, 0);
  maskRegions(c, o.regions, scale);
  return c.toDataURL("image/jpeg", 0.8);
}

/**
 * 얼굴·글자 인식용 사진: 밝기를 먼저 재서 어두우면 밝기 곡선을 올린 사본을 만든다(두 사진 모두 같은 순서).
 * 어두우면 인식이 놓치기 때문이다. 크기는 그대로라서 찾은 위치를 원본에 그대로 쓸 수 있다.
 */
export async function brightenForDetection(src: string): Promise<{ src: string; brightened: boolean; brightness: number }> {
  const img = await loadImage(src);
  const w = Math.min(ANALYZE_W, img.naturalWidth);
  const h = Math.max(3, Math.round((img.naturalHeight * w) / img.naturalWidth));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { src, brightened: false, brightness: 0 };
  ctx.drawImage(img, 0, 0, w, h);
  const q = computeQuality(ctx.getImageData(0, 0, w, h).data, w, h);
  if (q.brightness >= DARK_BELOW) return { src, brightened: false, brightness: q.brightness };
  const gamma = clamp(Math.log(clamp(q.brightness, 1, 254) / 255) / Math.log(BRIGHT_TARGET / 255), 1, GAMMA_LIMIT[1]);
  const f = noFixes();
  f.gamma.big = gamma;
  return { src: await applyPixelFixes(src, f, "big"), brightened: true, brightness: q.brightness };
}
