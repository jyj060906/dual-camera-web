// 구름 사진 프레임의 모양. 화면(SVG)과 저장 이미지(canvas)가 같은 경로와 같은 계산을 쓴다. 좌표는 100×66 상자다.

export const CLOUD_W = 100;
export const CLOUD_H = 66;
export const CLOUD_BORDER = 5; // 흰 테두리 두께(선 가운데가 경로라서 밖으로 보이는 것은 절반)

export type CloudPhoto = {
  src: string; // data URL
  ratio: number; // 너비/높이
  x: number; // 남는 부분 안에서의 위치(-1 ~ 1)
  y: number;
  zoom: number; // 1 = 구름 상자를 꽉 채움
};
export const CLOUD_ZOOM_MAX = 4;

// 타원 둘레를 따라 볼록한 호를 이어 붙인 한 개의 닫힌 경로
export const CLOUD_PATH = (() => {
  const N = 11;
  const pts = Array.from({ length: N }, (_, i) => {
    const a = (i / N) * Math.PI * 2 - Math.PI / 2 + 0.15;
    return [50 + 43 * Math.cos(a), 33 + 26 * Math.sin(a)];
  });
  const n = (v: number) => Math.round(v * 100) / 100;
  let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
  for (let i = 1; i <= N; i++) {
    const [px, py] = pts[i - 1];
    const [x, y] = pts[i % N];
    const r = n(Math.hypot(x - px, y - py) * 0.62);
    d += `A${r} ${r} 0 0 1 ${n(x)} ${n(y)}`;
  }
  return `${d}Z`;
})();

// 생각 말풍선 꼬리: 구름 밖으로 점점 작아지는 원. angle은 꼬리가 향하는 방향(도): 90 = 아래, 0 = 오른쪽, 270 = 위.
export const TAIL_DOWN = 90;
export function cloudTail(angle = TAIL_DOWN) {
  const a = (angle * Math.PI) / 180;
  const turn = a - Math.PI / 2; // 아래를 향한 모양을 돌린다
  const bx = 50 + 46 * Math.cos(a);
  const by = 33 + 31 * Math.sin(a);
  return [
    [0, 10, 5],
    [5, 21, 3.4],
    [9, 29, 2.2],
  ].map(([dx, dy, r]) => ({ x: bx + dx * Math.cos(turn) - dy * Math.sin(turn), y: by + dx * Math.sin(turn) + dy * Math.cos(turn), r }));
}

// 안쪽 사진이 놓이는 자리. 항상 상자를 덮는 크기라서 빈 곳이 생기지 않는다.
export function cloudImageBox(p: CloudPhoto) {
  const scale = Math.max(CLOUD_W / p.ratio, CLOUD_H) * p.zoom; // 사진 높이
  const h = scale;
  const w = scale * p.ratio;
  return {
    x: (CLOUD_W - w) / 2 + (p.x * (w - CLOUD_W)) / 2,
    y: (CLOUD_H - h) / 2 + (p.y * (h - CLOUD_H)) / 2,
    w,
    h,
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

// 안쪽 사진을 구름 좌표로 (dx, dy)만큼 밀고 배율을 곱한다.
export function moveCloudPhoto(p: CloudPhoto, dx: number, dy: number, zoomBy = 1): CloudPhoto {
  const zoom = clamp(p.zoom * zoomBy, 1, CLOUD_ZOOM_MAX);
  const box = cloudImageBox({ ...p, zoom });
  const slackX = (box.w - CLOUD_W) / 2;
  const slackY = (box.h - CLOUD_H) / 2;
  return {
    ...p,
    zoom,
    x: slackX > 0.01 ? clamp(p.x + dx / slackX, -1, 1) : 0,
    y: slackY > 0.01 ? clamp(p.y + dy / slackY, -1, 1) : 0,
  };
}
