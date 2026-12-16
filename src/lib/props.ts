// 표정·소품 스티커.
//  · 그림(public/stickers/*.png): 사용자가 준 소재의 배경을 투명하게 지운 것.
//  · 그린 도안: 브랜드·게임 그림이라 사용 권한을 확인하기 어려운 것은 같은 종류의 도안을 새로 그려 대신했다
//    (모자 2, 활, 화살, 곡괭이, 하트 줄 2, 소용돌이).
import type { Art, ArtPath } from "./stickers";

const image = (name: string, w: number, h: number): Art => ({ w, h, paths: [], image: `/stickers/${name}.png` });

// 표정 15개(원본 배열의 왼쪽 위부터 행 순서)
const FACE_LIST: [string, number, number][] = [
  ["(-_-)", 184, 97], ["(*-*)", 178, 98], ["(@-@)", 258, 99], ["(>~<)", 240, 97], ["(0-0)", 201, 97],
  ["(;-;)", 149, 97], ["(=_=)", 231, 97], ["(^_^)", 231, 97], ["(-3-)", 186, 97], ["(030)", 217, 97],
  ["(^o^)", 231, 97], ["(“-“)", 193, 97], ["(^_-)", 207, 97], ["(TдT)", 210, 98], ["(*_*)", 192, 98],
];
export const FACES = FACE_LIST.map(([label], i) => ({ art: `face-${String(i + 1).padStart(2, "0")}`, label }));

const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;
const circle4 = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

// 픽셀 그림: 한 글자가 한 칸. "."은 빈칸.
const COLORS: Record<string, string> = {
  k: "#2a2233", w: "#ffffff", r: "#ff4f6d", R: "#c9304c", p: "#ff9ac6", l: "#b9a7ff", L: "#8a73e6",
  m: "#8fe3d0", M: "#3aa893", y: "#ffd447", t: "#e9c9a0", T: "#b98a5e",
};
function grid(rows: string[], ox = 0, oy = 0, into = new Map<string, string>()) {
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = COLORS[row[x]];
      if (c) into.set(c, (into.get(c) ?? "") + rect(ox + x, oy + y, 1, 1));
    }
  });
  return into;
}
const pathsOf = (m: Map<string, string>): ArtPath[] => [...m].map(([fill, d]) => ({ fill, d }));
const pixel = (rows: string[]): Art => ({ w: rows[0].length, h: rows.length, paths: pathsOf(grid(rows)) });

const BOW = [
  "......kkkkk..",
  "....kkllllLk.",
  "...klLkkkkkk.",
  "..klLk....w..",
  "..kLk....w...",
  ".kpk....w....",
  "kpppk..w.....",
  "kpppk.w......",
  ".kpkkw.......",
  ".kLkw........",
  ".kLw.........",
  ".kw..........",
  "..k..........",
];
const ARROW = [
  ".........kkk.kkk",
  "........kpppkpppk",
  "........kpwpppppk",
  ".........kpppppk.",
  "..........kpppk..",
  ".........tTkpk...",
  "........tT..k....",
  ".......tT........",
  "......tT.........",
  ".....tT..........",
  "..kktT...........",
  ".kwwTk...........",
  "kwwkwwk..........",
  "kwk.kwwk.........",
  "kk...kkk.........",
];
const PICK = [
  "...kkkkkk.....",
  ".kkmmmmmmkk...",
  "kmmwwmmmmmmk..",
  ".kkkkkkMmmmmk.",
  "........tMmmk.",
  ".......tTkMmk.",
  "......tTk.kMMk",
  ".....tTk..kMMk",
  "....tTk...kMMk",
  "...tTk.....kMk",
  "..tTk......kk.",
  ".yTk..........",
  "yyk...........",
];
const HEART = [".kk...kk.", "krrk.krrk", "kwrrkrrRk", "kwrrrrrRk", "krrrrrrRk", ".krrrrRk.", "..krrRk..", "...kRk...", "....k...."];
const HALF = HEART.map((row) => [...row].map((c, x) => (x > 4 && "rRw".includes(c) ? "w" : c)).join(""));
const EMPTY = HEART.map((row) => [...row].map((c) => ("rRw".includes(c) ? "w" : c)).join(""));
const heartRow = (list: string[][]): Art => {
  const m = new Map<string, string>();
  list.forEach((h, i) => grid(h, i * 10, 0, m));
  return { w: list.length * 10 - 1, h: HEART.length, paths: pathsOf(m) };
};

const SPIRAL = [".lllll.", "l.....l", "l.lll.l", "l.l.l.l", "l.l...l", "l..lll.", ".l....."];
const swirls = (): Art => {
  const m = new Map<string, string>();
  const spots = [[10, 12], [30, 9], [46, 5], [6, 25], [27, 31], [42, 22], [8, 44], [24, 48], [45, 47], [37, 58]];
  spots.forEach(([x, y], i) => grid(i % 3 === 1 ? SPIRAL.map((r) => r.replace(/l/g, "L")) : SPIRAL, x, y, m));
  return { w: 58, h: 68, paths: pathsOf(m) };
};

const star = (cx: number, cy: number, r: number) =>
  `M${Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const q = i % 2 ? r * 0.45 : r;
    return `${(cx + q * Math.cos(a)).toFixed(2)} ${(cy + q * Math.sin(a)).toFixed(2)}`;
  }).join("L")}z`;

// 옆에서 본 야구 모자. 왼쪽이 챙, 오른쪽이 머리 부분이다.
const CROWN = "M28 52C27 22 47 7 66 7C87 7 98 26 97 52Q63 62 28 52z";
const BRIM = "M31 49Q62 60 62 58Q40 76 10 72Q2 70 6 65Q18 52 31 49z";
const BUTTON = "M61 9a5 3.4 0 1 1 10 0z";
function capStars(): Art {
  const stars = [[72, 19], [83, 26], [69, 32], [88, 40], [76, 45], [66, 46], [81, 14], [78, 34]].map(([x, y]) => star(x, y, 3.4)).join("");
  return {
    w: 100,
    h: 80,
    paths: [
      { fill: "#1f2f66", d: CROWN },
      // 앞쪽(왼쪽) 절반은 빨강·흰 줄무늬
      { fill: "#ffffff", d: "M28 52C27 27 41 11 58 8Q52 30 55 57Q40 57 28 52z" },
      { fill: "#c8253f", d: "M42 14Q48 9 58 8L56 16Q47 17 38 20zM31 28Q40 24 54 24L53 33Q40 33 28.5 37zM28 45Q40 42 54 42L54 50Q42 51 30 53z" },
      { fill: "#ffffff", d: stars + BUTTON },
      { fill: "#a81d34", d: BRIM },
    ],
  };
}
function capHeart(): Art {
  return {
    w: 100,
    h: 80,
    paths: [
      { fill: "#f0458c", d: CROWN },
      { fill: "#d63577", d: "M61 8Q54 30 56 57L59 57Q57 30 64 8z" },
      { fill: "#ffffff", d: "M79 44C72 39 68 35 68 30C68 24 76 23 79 29C82 23 90 24 90 30C90 35 86 39 79 44z" },
      { fill: "#ffffff", d: star(43, 34, 7) },
      { fill: "#f0458c", d: BUTTON },
      { fill: "#c92d6d", d: BRIM },
    ],
  };
}

// ── 안경·장식·캐릭터(모두 @camera?용으로 새로 그린 것) ──
const ring = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const hole = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0z`; // 반대로 돌려 구멍을 낸다
const oval = (cx: number, cy: number, rx: number, ry: number) => `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`;
const vector = (w: number, h: number, ...paths: [string, string][]): Art => ({ w, h, paths: paths.map(([fill, d]) => ({ fill, d })) });

const sunglasses = () =>
  vector(100, 36,
    ["#141414", "M2 6H45Q47 6 46.5 11C45 27 37 34 25 34S5 27 3.5 14zM98 6H55Q53 6 53.5 11C55 27 63 34 75 34S95 27 96.5 14zM44 8Q50 4 56 8V12Q50 9 44 12z"],
    ["#ffffff", "M9 11h7L11 23h-4zM60 11h7l-5 12h-4z"],
  );
const heartLens = (x: number) => `M${x} 38C${x - 14} 30 ${x - 22} 22 ${x - 22} 13C${x - 22} 2 ${x - 6} 0 ${x} 10C${x + 6} 0 ${x + 22} 2 ${x + 22} 13C${x + 22} 22 ${x + 14} 30 ${x} 38z`;
const heartGlasses = () =>
  vector(100, 40,
    ["#ff3f7f", heartLens(24) + heartLens(76) + "M43 11Q50 6 57 11V15Q50 11 43 15z"],
    ["#ffd3e3", "M9 12q1-6 8-6v3q-5 0-5 5zM61 12q1-6 8-6v3q-5 0-5 5z"],
  );
const PIXEL_SHADES = [
  "kkkkkkkkkkkkkkkkkkkkkkkk",
  ".kwwkkkkkkk..kwwkkkkkkk.",
  ".kkwwkkkkkk..kkwwkkkkkk.",
  "..kkkkkkkk....kkkkkkkk..",
  "...kkkkkk......kkkkkk...",
];
const roundGlasses = () => vector(100, 44, ["#6b4a2f", ring(24, 22, 21) + hole(24, 22, 17) + ring(76, 22, 21) + hole(76, 22, 17) + "M43 15Q50 9 57 15L55 19Q50 15 45 19z"]);
const ribbon = () =>
  vector(100, 70,
    ["#7c6cff", "M45 30C30 8 6 2 4 14C1 30 3 44 8 52C16 58 34 48 45 40zM55 30C70 8 94 2 96 14C99 30 97 44 92 52C84 58 66 48 55 40zM44 42L30 68L40 63L45 70L52 44zM56 42L70 68L60 63L55 70L48 44z"],
    ["#5a49d6", "M38 24Q22 18 14 24Q26 26 38 32zM62 24Q78 18 86 24Q74 26 62 32z"],
    ["#9d91ff", oval(50, 35, 10, 11)],
  );
const crown = () =>
  vector(100, 66,
    ["#ffcc33", "M6 58L2 14L28 32L50 4L72 32L98 14L94 58z"],
    ["#e0a100", "M6 54h88v10H6z"],
    ["#ff5d8f", circle4(50, 42, 7)],
    ["#4fd1c5", circle4(24, 45, 5) + circle4(76, 45, 5)],
    ["#fff3b0", circle4(2, 14, 4) + circle4(50, 5, 4) + circle4(98, 14, 4)],
  );
const bunnyEars = () =>
  vector(100, 74,
    ["#f4f1ff", "M26 66C12 50 6 8 18 3C32 0 40 40 40 62zM74 66C88 50 94 8 82 3C68 0 60 40 60 62z"],
    ["#ffb3cf", "M27 52C19 38 14 14 20 11C28 10 33 36 33 50zM73 52C81 38 86 14 80 11C72 10 67 36 67 50z"],
    ["#b9a7ff", "M14 74Q50 50 86 74L82 74Q50 58 18 74z"],
  );
const horns = () =>
  vector(100, 40,
    ["#d92d45", "M24 40C6 34 0 16 8 2C12 16 24 20 36 24C38 30 34 38 24 40zM76 40C94 34 100 16 92 2C88 16 76 20 64 24C62 30 66 38 76 40z"],
    ["#ff7486", "M13 14q4 9 14 11l-2 3q-10-3-12-14zM87 14q-4 9-14 11l2 3q10-3 12-14z"],
  );
const halo = () => vector(100, 34, ["#ffd84d", oval(50, 17, 48, 15) + "M14 17a36 7 0 1 1 72 0a36 7 0 1 1-72 0z"], ["#fff6bf", "M14 9Q34 2 56 4L55 6Q34 5 16 11z"]);
const headphones = () =>
  vector(100, 90,
    ["#2f2a44", "M10 62C6 24 24 3 50 3S94 24 90 62L80 62C83 30 70 13 50 13S17 30 20 62z"],
    ["#8fe3d0", oval(16, 66, 14, 22) + oval(84, 66, 14, 22)],
    ["#3aa893", oval(20, 66, 7, 13) + oval(80, 66, 7, 13)],
  );
const blush = () => vector(100, 26, ["rgba(255,105,140,0.55)", oval(16, 13, 16, 11) + oval(84, 13, 16, 11)], ["rgba(255,70,115,0.8)", "M9 17l5-9 3 1-5 9zM18 18l5-9 3 1-5 9zM77 17l5-9 3 1-5 9zM86 18l5-9 3 1-5 9z"]);
const flower = () =>
  vector(100, 100,
    ["#ffffff", [0, 1, 2, 3, 4, 5].map((i) => circle4(50 + 28 * Math.cos((i * Math.PI) / 3), 50 + 28 * Math.sin((i * Math.PI) / 3), 20)).join("")],
    ["#ffc93c", circle4(50, 50, 18)],
    ["#e59f00", circle4(44, 46, 3) + circle4(56, 48, 3) + circle4(49, 58, 3)],
  );
// 모찌냥: 연보라색 찹쌀떡 모양의 고양이. 머리에 새싹이 있다.
const mochiCat = () =>
  vector(100, 88,
    ["#b9a7ff", "M8 62C8 40 16 34 18 18L34 28Q50 22 66 28L82 18C84 34 92 40 92 62C92 80 74 86 50 86S8 80 8 62z"],
    ["#4fbf7a", "M49 27Q48 12 36 9Q36 22 49 27zM51 27Q53 8 68 6Q68 22 51 27z"],
    ["#2a2233", oval(34, 56, 4, 6) + oval(66, 56, 4, 6) + "M44 64q3 5 6 1q3 4 6-1l2 1q-4 8-8 2q-4 6-8-2z"],
    ["#ff8fb5", oval(22, 67, 7, 4) + oval(78, 67, 7, 4)],
  );
// 콩콩이: 잎 모자를 쓴 콩 친구
const beanBuddy = () =>
  vector(80, 100,
    ["#f2b84b", "M40 24C62 24 74 46 72 68C70 90 56 96 40 96S10 90 8 68C6 46 18 24 40 24z"],
    ["#3f9d6b", "M40 28Q14 34 8 18Q28 4 40 20Q52 0 74 12Q68 32 40 28z"],
    ["#2a2233", circle4(30, 60, 4.5) + circle4(52, 60, 4.5) + "M33 72q8 9 16 0l-2-1q-6 6-12 0z"],
    ["#ffffff", circle4(31.5, 58.5, 1.5) + circle4(53.5, 58.5, 1.5)],
  );
const CHERRY = [".......kkk..", ".....kkMk...", "....kMk.....", "...kMkMk....", "..kMk..kMk..", ".kkk....kkk.", "krrrk..krrrk", "krwrrk.krwrr", "krrrrk.krrrr", "krrrRk.krrrR", ".kRRk...kRRk", "..kk.....kk."];
const CLOVER = ["..kk.kk..", ".kMmkmMk.", ".kmmkmmk.", "..kkmkk..", "kkkmMmkkk", "kmMmkmMmk", "kmmk.kmmk", ".kk..Mkk.", ".....kM..", "......kM."];
const GEM = ["..kkkkkkk..", ".kmwwmmmMk.", "kmwmmmmmMMk", "kkkkkkkkkkk", ".kmwmmmMMk.", "..kmmmMMk..", "...kmmMk...", "....kMk....", ".....k....."];

// 분홍 "<3" 글자 하트
const loveText = () =>
  vector(100, 56,
    ["#ff5fa8", "M46 6L50 16L20 28L50 40L46 50L4 33V23zM58 4H82Q98 4 98 17Q98 25 90 28Q99 31 99 40Q99 53 82 53H57V41H80Q86 41 86 37.5T80 34H66V23H80Q85 23 85 19.5T80 16H58z"],
  );

type Prop = { label: string; size: number; art: () => Art };
export const ITEMS: Record<string, Prop> = {
  chopsticks: { label: "젓가락", size: 40, art: () => image("chopsticks", 487, 427) },
  "ears-brown": { label: "갈색 귀", size: 62, art: () => image("ears-brown", 600, 205) },
  "ears-pink": { label: "분홍 귀", size: 62, art: () => image("ears-pink", 600, 205) },
  "cap-stars": { label: "별무늬 모자", size: 45, art: capStars },
  "cap-heart": { label: "분홍 모자", size: 45, art: capHeart },
  mustache: { label: "콧수염", size: 28, art: () => image("mustache", 600, 171) },
  "tears-drops": { label: "눈물방울", size: 40, art: () => image("tears-drops", 232, 62) },
  "tears-stream": { label: "펑펑 눈물", size: 48, art: () => image("tears-stream", 600, 392) },
  bow: { label: "픽셀 활", size: 32, art: () => pixel(BOW) },
  arrow: { label: "픽셀 화살", size: 36, art: () => pixel(ARROW) },
  swirls: { label: "소용돌이", size: 60, art: swirls },
  bubble: { label: "말풍선", size: 42, art: () => image("bubble", 472, 248) },
  "hearts-full": { label: "하트 줄", size: 62, art: () => heartRow([HEART, HEART, HEART, HEART, HEART, HEART]) },
  "hearts-gauge": { label: "하트 게이지", size: 56, art: () => heartRow([HEART, HEART, HALF, EMPTY, EMPTY]) },
  pickaxe: { label: "픽셀 곡괭이", size: 30, art: () => pixel(PICK) },
  love: { label: "<3 하트", size: 16, art: loveText },
  sunglasses: { label: "선글라스", size: 45, art: sunglasses },
  "glasses-heart": { label: "하트 선글라스", size: 45, art: heartGlasses },
  "glasses-pixel": { label: "픽셀 선글라스", size: 45, art: () => pixel(PIXEL_SHADES) },
  "glasses-round": { label: "동그란 안경", size: 42, art: roundGlasses },
  ribbon: { label: "리본", size: 30, art: ribbon },
  crown: { label: "왕관", size: 34, art: crown },
  "ears-bunny": { label: "토끼 머리띠", size: 45, art: bunnyEars },
  horns: { label: "뿔", size: 45, art: horns },
  halo: { label: "천사 링", size: 36, art: halo },
  headphones: { label: "헤드폰", size: 55, art: headphones },
  blush: { label: "볼터치", size: 45, art: blush },
  flower: { label: "꽃", size: 20, art: flower },
  "mochi-cat": { label: "모찌냥", size: 30, art: mochiCat },
  "bean-buddy": { label: "콩콩이", size: 24, art: beanBuddy },
  cherry: { label: "픽셀 체리", size: 20, art: () => pixel(CHERRY) },
  clover: { label: "픽셀 클로버", size: 20, art: () => pixel(CLOVER) },
  gem: { label: "픽셀 보석", size: 20, art: () => pixel(GEM) },
};

// 크림(사용자가 준 사진의 배경을 지운 것). 머리 위에 올리도록 처음에는 위쪽에 크게 놓는다.
const CREAM_LIST: Record<string, [string, number, number]> = {
  "cream-mint": ["민트 크림", 354, 277],
  "cream-cherry": ["체리 생크림", 644, 598],
  "cream-swirl": ["체리 휘핑", 548, 403],
};
export const CREAMS = Object.entries(CREAM_LIST).map(([art, [label]]) => ({ art, label }));
export const isCream = (art: string) => art in CREAM_LIST;

export const isFace = (art: string) => art.startsWith("face-");
export function propArt(art: string): Art {
  if (isFace(art)) {
    const [, w, h] = FACE_LIST[Number(art.slice(5)) - 1];
    return image(art, w, h);
  }
  if (isCream(art)) return image(art, CREAM_LIST[art][1], CREAM_LIST[art][2]);
  return ITEMS[art].art();
}
