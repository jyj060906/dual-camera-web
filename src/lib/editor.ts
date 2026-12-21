export type Slot = "big" | "small";

// 띠지는 디자인이 미정이라 제외했다.
export type Frame = "rounded" | "square" | "circle" | "heart" | "star" | "polaroid";

export const FRAMES: { id: Frame; label: string; aspect: number }[] = [
  { id: "rounded", label: "기본", aspect: 3 / 4 },
  { id: "square", label: "네모", aspect: 1 },
  { id: "circle", label: "동그라미", aspect: 1 },
  { id: "heart", label: "하트", aspect: 1 },
  { id: "star", label: "별", aspect: 1 },
  { id: "polaroid", label: "폴라로이드", aspect: 4 / 5 },
];

export const STAR_CLIP =
  "polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)";

export type TextItem = {
  id: number;
  text: string;
  x: number; // 사진 틀 너비 대비 %
  y: number; // 사진 틀 높이 대비 %
  size: number; // 사진 틀 너비 대비 %
  color: string;
  weight: number; // 글자 두께 100~900
  scaleX: number; // 가로 폭 %
  scaleY: number; // 세로 길이 %
  font: FontId;
  outline: boolean; // 글자 둘레 윤곽선
  outlineColor: string; // 윤곽선 색
  rotate: number; // 도. 글자 상자의 가운데를 기준으로 돌린다
};

// 화면의 글자 변형. 늘인 뒤의 상자 가운데를 기준으로 돌리고, 저장 이미지(canvas)도 같은 순서로 그린다.
export const textTransform = (t: TextItem) => {
  const sx = t.scaleX / 100;
  const sy = t.scaleY / 100;
  return `translate(${sx * 50}%, ${sy * 50}%) rotate(${t.rotate}deg) translate(${-sx * 50}%, ${-sy * 50}%) scale(${sx}, ${sy})`;
};

// 윤곽선 두께(글자 크기 대비). 화면(CSS)과 저장 이미지(canvas)가 같은 값을 쓴다.
export const OUTLINE_WIDTH_EM = 0.16;
export const OUTLINE_MIN_SIZE = 3;
export const TEXT_SIZE_MIN = 3;
export const TEXT_SIZE_MAX = 40;
// 글자 가로·세로 늘이기(%) 범위. 손잡이로 끌어 바꾼다.
export const TEXT_SCALE_MIN = 20;
export const TEXT_SCALE_MAX = 600;

// 어떤 색 위에 올릴 글자·기호가 잘 보이도록 검정 또는 흰색을 고른다(밝은 바탕이면 검정).
export function outlineColorOf(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.55 ? "#000000" : "#ffffff";
}

// 작은 사진 프레임의 테두리(띠). 모든 프레임에서 켜고 끌 수 있다.
export type Border = {
  on: boolean;
  thickness: number; // 사진 틀 너비 대비 %
  color: string;
};

export const BORDER_THICKNESS_MIN = 0.2;
export const BORDER_THICKNESS_MAX = 12;
export const DEFAULT_BORDER: Border = { on: false, thickness: 1, color: "#ffffff" };

// 사진 한 장의 변형. 사진 틀(큰 사진은 화면 전체, 작은 사진은 프레임 안) 안에서 사진 자체를 움직인다.
// x·y: 틀 너비·높이 대비 이동 %, sx·sy: 가로·세로 배율(1 = 틀에 꽉 채움). 작은 사진은 가로·세로가 따로 바뀌지만, 큰 사진은 항상 sx = sy(비율 유지)다.
export type Xform = { x: number; y: number; sx: number; sy: number };
export const NO_XFORM: Xform = { x: 0, y: 0, sx: 1, sy: 1 };
export const XFORM_SCALE_MIN = 0.2;
export const XFORM_SCALE_MAX = 6;
// inFrame이 true이면 이동을 틀 크기 기준(cqw·cqh)으로 쓴다(PhotoImg). 아니면 요소 자신의 크기 기준(%)이다.
export const xformCss = (t: Xform, inFrame = false) =>
  inFrame
    ? `translate(${t.x}cqw, ${t.y}cqh) scale(${t.sx}, ${t.sy})`
    : `translate(${t.x}%, ${t.y}%) scale(${t.sx}, ${t.sy})`;
export const isNoXform = (t: Xform) => t.x === 0 && t.y === 0 && t.sx === 1 && t.sy === 1;

export type Adjust = { brightness: number; contrast: number; saturate: number };
export const NO_ADJUST: Adjust = { brightness: 100, contrast: 100, saturate: 100 };

// 필터를 늘리려면 이 목록에 한 줄만 추가하면 된다. effect는 CSS filter 값이다.
export const FILTERS = [
  { id: "none", label: "원본", effect: "" },
  { id: "bw", label: "흑백", effect: "grayscale(1)" },
  { id: "warm", label: "따뜻한", effect: "sepia(0.35) saturate(1.2)" },
  { id: "cool", label: "차가운", effect: "sepia(0.25) hue-rotate(170deg) saturate(1.1)" },
  { id: "vintage", label: "빈티지", effect: "sepia(0.5) contrast(0.9) brightness(1.05)" },
  { id: "yellow", label: "노랑", effect: "sepia(0.4) hue-rotate(12deg) saturate(1.1) contrast(0.88) brightness(1.08)" },
  { id: "digicam", label: "디카", effect: "brightness(1.15) contrast(1.12) saturate(0.85) hue-rotate(-6deg)" },
  { id: "film", label: "필름", effect: "sepia(0.3) hue-rotate(-10deg) saturate(0.8) contrast(0.85) brightness(1.05)" },
  { id: "glow", label: "글로우", effect: "sepia(0.35) saturate(1.1) contrast(0.9) brightness(1.12) blur(0.5px)" },
  { id: "creampink", label: "크림핑크", effect: "sepia(0.2) hue-rotate(-5deg) saturate(1.1) contrast(0.92) brightness(1.1)" },
  { id: "flash", label: "플래시", effect: "contrast(1.35) brightness(1.2) saturate(0.7)" },
  { id: "moody", label: "무드", effect: "sepia(0.28) hue-rotate(-28deg) saturate(1.15) contrast(0.9) brightness(1.08)" },
  { id: "warmred", label: "웜레드", effect: "sepia(0.35) hue-rotate(-12deg) saturate(1.3) contrast(1.1) brightness(0.98)" },
] as const;

export type FilterId = (typeof FILTERS)[number]["id"];

export const filterOf = (a: Adjust, f: FilterId) =>
  `brightness(${a.brightness}%) contrast(${a.contrast}%) saturate(${a.saturate}%) ${
    FILTERS.find((x) => x.id === f)!.effect
  }`;


// 글꼴을 늘리려면 layout.tsx에 폰트를 불러오고 이 목록에 한 줄을 추가한다.
export const FONTS = [
  { id: "default", label: "기본", cssVar: "--font-geist-sans" },
  { id: "notosans", label: "고딕", cssVar: "--font-noto-sans-kr" },
  { id: "notoserif", label: "명조", cssVar: "--font-noto-serif-kr" },
  { id: "blackhan", label: "블랙한산스", cssVar: "--font-black-han-sans" },
  { id: "anton", label: "Anton", cssVar: "--font-anton" },
  { id: "bebas", label: "Bebas", cssVar: "--font-bebas-neue" },
  { id: "playfair", label: "Playfair", cssVar: "--font-playfair" },
] as const;

export type FontId = (typeof FONTS)[number]["id"];

// 영문 전용 글꼴로 한글을 쓰면 글자가 깨지지 않도록 한글 고딕을 대체 글꼴로 이어 붙인다.
const FALLBACK_VAR = "--font-noto-sans-kr";

export const fontCss = (id: FontId) =>
  `var(${FONTS.find((f) => f.id === id)!.cssVar}), var(${FALLBACK_VAR}), sans-serif`;

export const FONT_FALLBACK_VAR = FALLBACK_VAR;

// 사진 자체의 가로·세로 비율 변형(자르기와 별개). 사진 층의 가운데를 기준으로 늘이고 줄인다.
export type Stretch = { x: number; y: number };
export const NO_STRETCH: Stretch = { x: 1, y: 1 };
export const STRETCH_MIN = 0.3;
export const STRETCH_MAX = 1.7;
// 사진을 아래로 내려 위쪽에 만드는 흰 여백(사진 높이 대비 %)
export const SPACE_MAX = 60;
