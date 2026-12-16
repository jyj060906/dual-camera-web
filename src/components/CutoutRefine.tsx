"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cutoutFromAlpha, type Cutout } from "@/lib/cutout";
import { errorMessage } from "@/lib/errors";

type Tool = "erase" | "restore" | "move";
type Pt = { x: number; y: number };
type Stroke = { mode: "erase" | "restore"; radius: number; points: Pt[] }; // 사진(작업 크기) 좌표
type History = { past: Stroke[][]; now: Stroke[]; future: Stroke[][] };
type View = { zoom: number; x: number; y: number }; // zoom 1 = 화면에 전부 보임, x·y = 화면 px 이동

const ZOOM_MAX = 8;
const CHECKER = { backgroundImage: "repeating-conic-gradient(#c9c9c9 0% 25%, #ffffff 0% 50%)", backgroundSize: "20px 20px" };
const canvasOf = (w: number, h: number) => Object.assign(document.createElement("canvas"), { width: w, height: h });

// 자국 하나(또는 이어지는 한 토막)를 투명도 판에 칠한다.
function paint(ctx: CanvasRenderingContext2D, stroke: Stroke, from = 0) {
  const pts = stroke.points;
  ctx.save();
  ctx.globalCompositeOperation = stroke.mode === "erase" ? "destination-out" : "source-over";
  ctx.strokeStyle = ctx.fillStyle = "#000";
  ctx.lineWidth = stroke.radius * 2;
  ctx.lineCap = ctx.lineJoin = "round";
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, stroke.radius, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(pts[from].x, pts[from].y);
    for (let i = from + 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  }
  ctx.restore();
}

// AI가 만든 초기 누끼를 손으로 다듬는다. 여기서는 AI를 다시 부르지 않는다.
export default function CutoutRefine({ img, alpha, onBack, onAdd }: { img: HTMLImageElement; alpha: HTMLCanvasElement; onBack: () => void; onAdd: (c: Cutout) => void }) {
  const W = alpha.width;
  const H = alpha.height;
  const [tool, setTool] = useState<Tool>("erase");
  const [size, setSize] = useState(32); // 브러시 지름(화면 px). 확대하면 그만큼 세밀해진다.
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
  const [original, setOriginal] = useState(false);
  const [history, setHistory] = useState<History>({ past: [], now: [], future: [] });
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [error, setError] = useState<string | null>(null);
  const [ring, setRing] = useState<Pt | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layers = useRef<{ mask: HTMLCanvasElement; cut: HTMLCanvasElement } | null>(null);
  const viewRef = useRef(view);
  const originalRef = useRef(original);
  const pointers = useRef(new Map<number, Pt>());
  const stroke = useRef<Stroke | null>(null);
  const pinch = useRef<{ d: number; mid: Pt; view: View } | null>(null);
  const pinched = useRef(false); // 두 손가락을 댔으면 모두 뗄 때까지 칠하지 않는다

  // 화면 px ↔ 사진 좌표
  const scaleOf = useCallback((v: View) => (box.w ? Math.min(box.w / W, box.h / H) * v.zoom : 1), [box, W, H]);
  const toImage = (p: Pt, v = viewRef.current): Pt => {
    const s = scaleOf(v);
    return { x: (p.x - box.w / 2 - v.x) / s + W / 2, y: (p.y - box.h / 2 - v.y) / s + H / 2 };
  };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const l = layers.current;
    if (!canvas || !l || !box.w) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(box.w * dpr)) canvas.width = Math.round(box.w * dpr);
    if (canvas.height !== Math.round(box.h * dpr)) canvas.height = Math.round(box.h * dpr);
    const c = l.cut.getContext("2d")!;
    c.globalCompositeOperation = "copy";
    c.drawImage(img, 0, 0, W, H);
    c.globalCompositeOperation = "destination-in";
    c.drawImage(l.mask, 0, 0);
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const v = viewRef.current;
    const s = scaleOf(v);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (box.w / 2 + v.x - (W * s) / 2), dpr * (box.h / 2 + v.y - (H * s) / 2));
    ctx.imageSmoothingEnabled = s < 3;
    if (originalRef.current) ctx.drawImage(img, 0, 0, W, H);
    else ctx.drawImage(l.cut, 0, 0);
  }, [box, img, W, H, scaleOf]);

  // 판 = AI 결과 + 지금까지의 자국
  const rebuild = useCallback(
    (strokes: Stroke[]) => {
      const l = layers.current;
      if (!l) return;
      const m = l.mask.getContext("2d")!;
      m.globalCompositeOperation = "copy";
      m.drawImage(alpha, 0, 0);
      m.globalCompositeOperation = "source-over";
      strokes.forEach((s) => paint(m, s));
    },
    [alpha],
  );

  useEffect(() => {
    layers.current = { mask: canvasOf(W, H), cut: canvasOf(W, H) };
  }, [W, H]);
  useEffect(() => {
    const el = canvasRef.current!.parentElement!;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    rebuild(history.now);
    draw();
  }, [history, rebuild, draw]);
  useEffect(() => {
    viewRef.current = view;
    originalRef.current = original;
    draw();
  }, [view, original, draw]);

  const clampView = (v: View): View => {
    const zoom = Math.min(ZOOM_MAX, Math.max(1, v.zoom));
    const s = scaleOf({ ...v, zoom });
    const mx = Math.max(0, (W * s - box.w) / 2);
    const my = Math.max(0, (H * s - box.h) / 2);
    return { zoom, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) };
  };
  // focus(화면 px) 아래의 사진 점이 그대로 있게 확대한다.
  const zoomAt = (from: View, zoom: number, focus: Pt, to: Pt = focus): View => {
    const p = toImage(focus, from);
    const s = scaleOf({ ...from, zoom: Math.min(ZOOM_MAX, Math.max(1, zoom)) });
    return clampView({ zoom, x: to.x - box.w / 2 - (p.x - W / 2) * s, y: to.y - box.h / 2 - (p.y - H / 2) * s });
  };

  const local = (e: React.PointerEvent): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const two = () => {
    const [a, b] = [...pointers.current.values()];
    return { d: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  function down(e: React.PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    if (pointers.current.size === 2) {
      // 확대·이동 시작: 첫 손가락이 남긴 자국은 버린다.
      pinched.current = true;
      if (stroke.current) {
        stroke.current = null;
        rebuild(history.now);
        draw();
      }
      setRing(null);
      pinch.current = { ...two(), view: viewRef.current };
      return;
    }
    if (pointers.current.size > 2 || pinched.current || tool === "move" || original) return;
    const p = local(e);
    stroke.current = { mode: tool, radius: size / 2 / scaleOf(viewRef.current), points: [toImage(p)] };
    setRing(p);
  }

  function move(e: React.PointerEvent) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    if (pinch.current && pointers.current.size >= 2) {
      const now = two();
      setView(zoomAt(pinch.current.view, (pinch.current.view.zoom * now.d) / pinch.current.d, pinch.current.mid, now.mid));
      return;
    }
    if (tool === "move" && !pinched.current) {
      setView((v) => clampView({ ...v, x: v.x + p.x - prev.x, y: v.y + p.y - prev.y }));
      return;
    }
    const s = stroke.current;
    const l = layers.current;
    if (!s || !l) return;
    s.points.push(toImage(p));
    paint(l.mask.getContext("2d")!, s, s.points.length - 2);
    draw();
    setRing(p);
  }

  function up(e: React.PointerEvent, cancelled = false) {
    if (!pointers.current.delete(e.pointerId)) return;
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size > 0) return;
    pinched.current = false;
    setRing(null);
    const s = stroke.current;
    stroke.current = null;
    if (!s) return;
    if (cancelled) {
      rebuild(history.now);
      draw();
      return;
    }
    setHistory((h) => ({ past: [...h.past, h.now], now: [...h.now, s], future: [] }));
  }

  const undo = () => setHistory((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future] } : h));
  const redo = () => setHistory((h) => (h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h));
  const reset = () => setHistory((h) => (h.now.length ? { past: [...h.past, h.now], now: [], future: [] } : h));
  const center = { x: box.w / 2, y: box.h / 2 };

  function add() {
    const l = layers.current;
    if (!l) return;
    try {
      rebuild(history.now);
      onAdd(cutoutFromAlpha(img, l.mask));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const button = "h-11 flex-1 rounded-full border text-[13px] font-bold disabled:opacity-40";
  const on = "bg-foreground text-background";
  return (
    <div role="dialog" aria-label="누끼 다듬기" className="fixed inset-0 z-40 flex flex-col gap-2 overflow-y-auto bg-background px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="flex h-14 flex-none items-center justify-between">
        <button type="button" onClick={onBack} className="h-11 px-2 font-bold">
          ‹ 뒤로
        </button>
        <h2 className="text-lg font-extrabold">누끼 다듬기</h2>
        <button type="button" aria-pressed={original} onClick={() => setOriginal((v) => !v)} className={`h-11 rounded-full border px-3 text-[13px] font-bold ${original ? on : ""}`}>
          원본 보기
        </button>
      </div>
      <div className="relative min-h-[240px] w-full flex-1 overflow-hidden rounded-[12px]" style={original ? { background: "#222" } : CHECKER}>
        <canvas
          ref={canvasRef}
          data-refine
          data-zoom={view.zoom.toFixed(2)}
          data-pan={`${view.x.toFixed(1)},${view.y.toFixed(1)}`}
          aria-label="브러시로 다듬기"
          className="absolute inset-0 h-full w-full touch-none"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={(e) => up(e)}
          onPointerCancel={(e) => up(e, true)}
          onWheel={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setView(zoomAt(viewRef.current, viewRef.current.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), { x: e.clientX - r.left, y: e.clientY - r.top }));
          }}
        />
        {ring && tool !== "move" && <span aria-hidden className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white mix-blend-difference" style={{ left: ring.x, top: ring.y, width: size, height: size }} />}
      </div>
      {error && (
        <p role="alert" className="flex-none text-sm text-red-600">
          {error}
        </p>
      )}
      <div role="radiogroup" aria-label="도구" className="flex flex-none gap-2">
        {(
          [
            ["erase", "지우기"],
            ["restore", "복원"],
            ["move", "이동"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={tool === id} onClick={() => setTool(id)} className={`${button} ${tool === id ? on : ""}`}>
            {label}
          </button>
        ))}
      </div>
      <label className="flex min-h-10 flex-none items-center gap-3 text-sm">
        <span className="w-16 flex-none">브러시</span>
        <input type="range" min={6} max={80} value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="브러시 크기" className="min-w-0 flex-1" />
      </label>
      <label className="flex min-h-10 flex-none items-center gap-3 text-sm">
        <span className="w-16 flex-none">확대</span>
        <input type="range" min={1} max={ZOOM_MAX} step={0.1} value={view.zoom} onChange={(e) => setView(zoomAt(viewRef.current, Number(e.target.value), center))} aria-label="확대" className="min-w-0 flex-1" />
      </label>
      <div className="flex flex-none gap-2">
        <button type="button" disabled={!history.past.length} onClick={undo} className={button}>
          실행 취소
        </button>
        <button type="button" disabled={!history.future.length} onClick={redo} className={button}>
          다시 실행
        </button>
        <button type="button" disabled={!history.now.length} onClick={reset} className={button}>
          AI 결과로 되돌리기
        </button>
      </div>
      <button type="button" onClick={add} className="h-12 flex-none rounded-full bg-foreground text-sm font-bold text-background">
        스티커로 추가
      </button>
    </div>
  );
}
