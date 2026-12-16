// 꾸미기 도안. 모든 도안은 @camera?용으로 새로 그린 벡터(경로 + 색)라서, 화면(SVG)과 저장 이미지(canvas)가 같은 값을 그대로 쓴다.
// 도안 좌표는 w×h 상자이고, 사진 위에서는 상자의 가운데(x·y)·너비(size)·회전(rotate)으로 놓는다.

import type { Cutout } from "./cutout";
import { CREAMS, FACES, ITEMS, isCream, isFace, propArt } from "./props";
import { CLOUD_H, CLOUD_PATH, CLOUD_W, type CloudPhoto } from "./cloud";

export type StickerKind = "pixel" | "shape" | "frame" | "face" | "item" | "cream";

export type Sticker = {
  id: number;
  art: string;
  x: number; // 가운데 위치: 사진 너비 대비 %
  y: number; // 가운데 위치: 사진 높이 대비 %
  size: number; // 사진 너비 대비 %
  rotate: number; // 도
  color: string; // 색을 바꿀 수 있는 도안(도형·프레임)에만 쓴다
  photo?: CloudPhoto; // 구름 사진: 안쪽 사진
  tail?: boolean; // 구름 사진: 생각 말풍선 꼬리
  tailAngle?: number; // 꼬리가 향하는 방향(도). 없으면 아래
  cutout?: Cutout; // 누끼 스티커: 오려낸 그림
};

export type ArtPath = { d: string; fill: string };
export type Art = { w: number; h: number; paths: ArtPath[]; image?: string }; // image가 있으면 그 그림을 상자에 채운다

export const STICKER_SIZE_MIN = 5;
export const STICKER_SIZE_MAX = 200;
export const SHAPE_COLORS = ["#e8ff47", "#5df2d6", "#ff8ad8", "#8fb8ff", "#ffffff", "#0a0a0a"];

const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;
const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

// 픽셀 도안: 한 글자가 한 칸. "."은 빈칸이고 나머지 글자는 PALETTE의 색이다.
const PALETTE: Record<string, string> = {
  k: "#1b1b1b",
  w: "#ffffff",
  y: "#ffd447",
  o: "#f29a2e",
  b: "#c98a4b",
  d: "#6b3f22",
  p: "#ff6fa5",
  r: "#ff4f6d",
  s: "#cfe6ff",
  u: "#4d7cff",
  g: "#dcdcdc",
  n: "#8a8a8a",
};

const PIXELS: Record<string, string[]> = {
  star: [
    "......k......",
    ".....kyk.....",
    ".....kyk.....",
    "....kywyk....",
    "kkkkkywyykkkk",
    "kyyyyyyyyyyok",
    ".kyyyyyyyyok.",
    "..kyykyykok..",
    "..kyykyyyok..",
    ".kyyyyyyyyok.",
    ".kyyokkkyyok.",
    "kyokk...kkoyk",
    "kkk.......kkk",
  ],
  letter: [
    "kkkkkkkkkkkkkkk",
    "kgwwwwwwwwwwwgk",
    "kwgwwwwwwwwwgwk",
    "kwwgwpwwwpwgwwk",
    "kwwwpppwpppwwwk",
    "kwwwpppppppwwwk",
    "kwwwwpppppwwwwk",
    "kwwgwwpppwwgwwk",
    "kwgwwwwpwwwwgwk",
    "kgwwwwwwwwwwwgk",
    "kkkkkkkkkkkkkkk",
  ],
  wingL: [
    "..kkk.........",
    ".kwwwkk.......",
    "kwwwwwwkk.....",
    "kwwwwwwwwkk...",
    "kwwsswwwwwwkk.",
    ".kwwwsswwwwwwk",
    "..kwwwwsswwwwk",
    "...kkwwwwsswwk",
    "..kwwwwwwwwsk.",
    "...kkkwwwwwk..",
    "......kkkkk...",
  ],
  cookie: [
    "....kkkkk....",
    "..kkbbbbbkk..",
    ".kbbddbbbbbk.",
    ".kbbddbbbddk.",
    "kbbbbbbbbddbk",
    "kbbbbbddbbbbk",
    "kbddbbddbbbbk",
    "kbddbbbbbbdbk",
    "kbbbbbbbbbbbk",
    ".kbbbbddbbbk.",
    ".kbbbbddbbok.",
    "..kkbbbbbkk..",
    "....kkkkk....",
  ],
  heart: [
    "..kkk...kkk..",
    ".krrrk.krrrk.",
    "krwwrrkrrrrrk",
    "krwrrrrrrrrrk",
    "krrrrrrrrrrrk",
    ".krrrrrrrrrk.",
    "..krrrrrrrk..",
    "...krrrrrk...",
    "....krrrk....",
    ".....krk.....",
    "......k......",
  ],
  button: [
    ".kkkkkkkkkkkkkkkkk.",
    "kwwwwwwwwwwwwwwwwwk",
    "kwgggggggggggggggnk",
    "kwggggkkggggggggggk",
    "kwggggkkkkggggggggk",
    "kwggggkkkkkkggggggk",
    "kwggggkkkkggggggggk",
    "kwggggkkgggggggggnk",
    "kwnnnnnnnnnnnnnnnnk",
    ".kkkkkkkkkkkkkkkkk.",
  ],
};
PIXELS.wingR = PIXELS.wingL.map((row) => [...row].reverse().join(""));

function pixelArt(rows: string[]): Art {
  const byColor = new Map<string, string>();
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const ch = row[x];
      let n = 1;
      while (row[x + n] === ch) n++;
      if (ch !== ".") byColor.set(PALETTE[ch], (byColor.get(PALETTE[ch]) ?? "") + rect(x, y, n, 1));
      x += n;
    }
  });
  return { w: rows[0].length, h: rows.length, paths: [...byColor].map(([fill, d]) => ({ fill, d })) };
}

const SHAPES: Record<string, (color: string) => Art> = {
  circle: (c) => ({ w: 20, h: 20, paths: [{ fill: c, d: circle(10, 10, 10) }] }),
  ring: (c) => ({ w: 20, h: 20, paths: [{ fill: c, d: `${circle(10, 10, 10)}M3 10a7 7 0 1 1 14 0a7 7 0 1 1 -14 0z` }] }),
  drop: (c) => ({ w: 16, h: 22, paths: [{ fill: c, d: "M8 0C11 6 16 10 16 14a8 8 0 0 1-16 0C0 10 5 6 8 0z" }] }),
  dots: (c) => ({
    w: 40,
    h: 30,
    paths: [{ fill: c, d: circle(6, 8, 5) + circle(20, 4, 2.5) + circle(33, 10, 6) + circle(16, 19, 3.5) + circle(4, 25, 2.5) + circle(28, 25, 4) }],
  }),
  sparkle: (c) => ({ w: 20, h: 20, paths: [{ fill: c, d: "M10 0C11 6 14 9 20 10C14 11 11 14 10 20C9 14 6 11 0 10C6 9 9 6 10 0z" }] }),
};

// 프레임 장식은 사진과 같은 비율(aspect = 너비/높이)의 상자에 그린다. 처음에는 사진에 꼭 맞게 놓인다.
const FRAMES: Record<string, (color: string, h: number) => ArtPath[]> = {
  film: (c, h) => {
    let holes = "";
    for (let x = 2; x < 100; x += 8) holes += rect(x, 2, 4, 3) + rect(x, h - 5, 4, 3);
    return [
      { fill: c, d: rect(0, 0, 100, 7) + rect(0, h - 7, 100, 7) },
      { fill: c.toLowerCase() === "#ffffff" ? "#0a0a0a" : "#ffffff", d: holes },
    ];
  },
  corners: (c, h) => {
    // 네 귀퉁이의 계단 모양 픽셀 장식
    const step = (x: number, y: number, sx: 1 | -1, sy: 1 | -1) =>
      [
        [0, 0, 18, 3],
        [0, 3, 3, 15],
        [3, 3, 6, 3],
        [3, 6, 3, 3],
      ]
        .map(([dx, dy, w, hh]) => rect(sx === 1 ? x + dx : x - dx - w, sy === 1 ? y + dy : y - dy - hh, w, hh))
        .join("");
    return [{ fill: c, d: step(2, 2, 1, 1) + step(98, 2, -1, 1) + step(2, h - 2, 1, -1) + step(98, h - 2, -1, -1) }];
  },
  checker: (c, h) => {
    let d = "";
    for (let row = 0; row < 3; row++) for (let i = row % 2; i < 20; i += 2) d += rect(i * 5, h - 15 + row * 5, 5, 5);
    return [{ fill: c, d }];
  },
  window: (c, h) => {
    const ink = c.toLowerCase() === "#0a0a0a" ? "#ffffff" : "#0a0a0a";
    return [
      { fill: c, d: rect(0, h - 13, 100, 13) },
      { fill: ink, d: rect(0, h - 13, 100, 0.8) + rect(4, h - 8.5, 36, 1.2) + rect(4, h - 5.5, 24, 1.2) },
      // 오른쪽의 창 버튼 세 개(최소화·최대화·닫기 느낌)
      { fill: ink, d: rect(68, h - 6, 6, 1.4) + rect(77, h - 9.5, 6, 1) + rect(77, h - 5.5, 6, 1) + rect(77, h - 9.5, 1, 5) + rect(82, h - 9.5, 1, 5) },
      { fill: ink, d: `M87 ${h - 9.5}h1.6l4 4h-1.6zM92.6 ${h - 9.5}h-1.6l-4 4h1.6z` },
    ];
  },
};

export const CATALOG: Record<StickerKind, { art: string; label: string }[]> = {
  pixel: [
    { art: "star", label: "별" },
    { art: "letter", label: "편지" },
    { art: "wingL", label: "왼쪽 날개" },
    { art: "wingR", label: "오른쪽 날개" },
    { art: "cookie", label: "쿠키" },
    { art: "heart", label: "하트" },
    { art: "button", label: "게임 버튼" },
  ],
  shape: [
    { art: "circle", label: "원" },
    { art: "ring", label: "고리" },
    { art: "drop", label: "물방울" },
    { art: "dots", label: "점" },
    { art: "sparkle", label: "반짝임" },
  ],
  frame: [
    { art: "cloud", label: "구름 사진" },
    { art: "film", label: "필름" },
    { art: "corners", label: "픽셀 모서리" },
    { art: "checker", label: "체크 바닥" },
    { art: "window", label: "레트로 창" },
  ],
  face: FACES,
  item: Object.entries(ITEMS).map(([art, v]) => ({ art, label: v.label })),
  cream: CREAMS,
};

export const isCloud = (art: string) => art === "cloud";
export const kindOf = (art: string): StickerKind => (isCream(art) ? "cream" : isFace(art) ? "face" : art in ITEMS ? "item" : art in PIXELS ? "pixel" : art in SHAPES ? "shape" : "frame");
export const labelOf = (art: string) => art === "cutout" ? "추가한 사진" : CATALOG[kindOf(art)].find((x) => x.art === art)?.label ?? "장식";

// aspect는 사진의 너비/높이(프레임 장식만 쓴다).
export function artOf(art: string, color: string, aspect: number): Art {
  if (isCloud(art)) return { w: CLOUD_W, h: CLOUD_H, paths: [{ d: CLOUD_PATH, fill: "#ffffff" }] };
  if (isCream(art) || isFace(art) || art in ITEMS) return propArt(art);
  if (art in PIXELS) return pixelArt(PIXELS[art]);
  if (art in SHAPES) return SHAPES[art](color);
  const h = 100 / aspect;
  return { w: 100, h, paths: FRAMES[art](color, h) };
}

// 새로 붙일 때의 기본 위치·크기
export function newSticker(id: number, art: string, index: number): Sticker {
  const kind = kindOf(art);
  if (isCloud(art)) {
    // 구름 세 개까지는 위쪽에 흩어 놓는다.
    const spot = [
      [28, 20],
      [72, 22],
      [50, 44],
    ][index % 3];
    return { id, art, x: spot[0], y: spot[1], size: 40, rotate: 0, color: "#ffffff", tail: true };
  }
  if (kind === "cream") return { id, art, x: 50, y: 20 + (index % 3) * 4, size: 62, rotate: 0, color: "#ffffff" };
  if (kind === "face" || kind === "item") {
    const n = (index % 9) * 4;
    return { id, art, x: 38 + n, y: 34 + n, size: kind === "face" ? 30 : ITEMS[art].size, rotate: 0, color: "#ffffff" };
  }
  if (kind === "frame") return { id, art, x: 50, y: 50, size: 100, rotate: 0, color: art === "film" ? "#0a0a0a" : "#ffffff" };
  // 연달아 붙여도 겹쳐 보이지 않게 조금씩 비켜 놓는다.
  const off = (index % 9) * 4;
  return { id, art, x: 38 + off, y: 36 + off, size: kind === "pixel" ? 24 : 18, rotate: 0, color: SHAPE_COLORS[0] };
}
