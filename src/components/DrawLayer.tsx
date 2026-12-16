"use client";

import { useEffect, useRef, useState } from "react";
import { addStroke, applySoften, blurredCopy, renderStrokes, type Stroke } from "@/lib/drawing";

export type Zoom = { scale: number; x: number; y: number }; // 편집 화면만 확대·이동한다(저장에는 영향 없음)
export const NO_ZOOM: Zoom = { scale: 1, x: 0, y: 0 };
export const ZOOM_MAX = 5;

type Pt = { x: number; y: number };

// 사진 틀 위의 그리기 층. active면 한 손가락은 그리기, 두 손가락은 확대·이동이다.
export default function DrawLayer({
  strokes,
  active,
  make,
  onStroke,
  zoom,
  onZoom,
}: {
  strokes: Stroke[];
  active: boolean;
  make: () => Omit<Stroke, "points">;
  onStroke: (s: Stroke) => void;
  zoom: Zoom;
  onZoom: (z: Zoom) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const done = useRef<HTMLCanvasElement | null>(null);
  const current = useRef<Stroke | null>(null);
  const pointers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ d: number; mid: Pt; zoom: Zoom; origin: Pt } | null>(null);
  const pinched = useRef(false);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = ref.current!;
    const measure = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 화면용 판의 해상도는 너비 1080까지만(저장본과 같은 크기). 확대할 때마다 키우지 않는다.
  const ratio = typeof window === "undefined" || !size.w ? 1 : Math.min(window.devicePixelRatio || 1, 1080 / size.w);
  const W = Math.round(size.w * ratio);
  const H = Math.round(size.h * ratio);
  // 지금까지 그린 획이 담긴 판과 그 획 목록
  const drawn = useRef<Stroke[]>([]);
  const frame = useRef(0);
  // 문지르는 동안 쓸 흐린 판(한 번의 조작마다 한 번만 만든다)
  const blurred = useRef<{ stroke: Stroke; image: HTMLCanvasElement } | null>(null);

  // 화면 = 완성된 획 판 + 지금 긋는 획. 화면을 새로 그리는 때에 한 번만 한다.
  const paintNow = () => {
    frame.current = 0;
    const canvas = ref.current;
    const base = done.current;
    if (!canvas || !base) return;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(base, 0, 0);
    const s = current.current;
    if (!s) return;
    if (s.kind !== "soften") {
      addStroke(ctx, s);
      return;
    }
    if (blurred.current?.stroke !== s) blurred.current = { stroke: s, image: blurredCopy(base, s) };
    applySoften(ctx, s, blurred.current.image);
  };
  const show = () => {
    if (!frame.current) frame.current = requestAnimationFrame(paintNow);
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !W || !H) return;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    done.current ??= document.createElement("canvas");
    const base = done.current;
    const prev = drawn.current;
    const appended = base.width === W && base.height === H && strokes.length >= prev.length && prev.every((s, i) => strokes[i] === s);
    // 획이 더해지기만 했으면 새 획만 얹고, 되돌리기·크기 변화일 때만 처음부터 다시 그린다.
    if (appended) strokes.slice(prev.length).forEach((s) => addStroke(base.getContext("2d")!, s));
    else renderStrokes(strokes, W, H, base);
    drawn.current = strokes;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(base, 0, 0);
  }, [strokes, W, H]);

  const local = (e: React.PointerEvent): Pt => {
    const r = e.currentTarget.getBoundingClientRect(); // 확대·이동이 반영된 위치
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.width };
  };
  const two = () => {
    const [a, b] = [...pointers.current.values()];
    return { d: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!active) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      // 확대·이동: 첫 손가락이 남긴 선은 버린다.
      pinched.current = true;
      current.current = null;
      show();
      const r = e.currentTarget.getBoundingClientRect();
      // origin: 확대·이동하기 전 틀의 가운데(화면 px)
      pinch.current = { ...two(), zoom, origin: { x: r.left + r.width / 2 - zoom.x, y: r.top + r.height / 2 - zoom.y } };
      return;
    }
    if (pointers.current.size > 2 || pinched.current) return;
    current.current = { ...make(), points: [local(e)] };
    show();
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    e.stopPropagation();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (p && pointers.current.size >= 2) {
      const now = two();
      const scale = Math.min(ZOOM_MAX, Math.max(1, (p.zoom.scale * now.d) / p.d));
      // 처음 손가락 사이에 있던 사진의 점이 지금 손가락 사이에 오도록 옮긴다.
      const px = (p.mid.x - p.origin.x - p.zoom.x) / p.zoom.scale;
      const py = (p.mid.y - p.origin.y - p.zoom.y) / p.zoom.scale;
      const mx = ((scale - 1) * size.w) / 2;
      const my = ((scale - 1) * size.h) / 2;
      onZoom({ scale, x: Math.min(mx, Math.max(-mx, now.mid.x - p.origin.x - px * scale)), y: Math.min(my, Math.max(-my, now.mid.y - p.origin.y - py * scale)) });
      return;
    }
    if (!current.current) return;
    current.current.points.push(local(e));
    show();
  }

  function up(e: React.PointerEvent<HTMLCanvasElement>, cancelled = false) {
    if (!pointers.current.delete(e.pointerId)) return;
    e.stopPropagation();
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size > 0) return;
    pinched.current = false;
    const s = current.current;
    current.current = null;
    blurred.current = null;
    if (s && !cancelled) onStroke(s);
    else show();
  }

  return (
    <canvas
      ref={ref}
      data-drawing
      aria-label={active ? "그리기 판" : "그린 선"}
      className={`absolute inset-0 h-full w-full ${active ? "cursor-crosshair touch-none" : "pointer-events-none"}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={(e) => up(e)}
      onPointerCancel={(e) => up(e, true)}
      onClick={(e) => e.stopPropagation()}
    />
  );
}
