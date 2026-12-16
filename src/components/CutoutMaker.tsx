"use client";

import { useEffect, useRef, useState } from "react";
import { cutoutFromAlpha, detectSubjects, makeAlpha, maskAt, type Cutout, type Mask, type Subject } from "@/lib/cutout";
import { errorMessage } from "@/lib/errors";
import { loadImage } from "@/lib/halfImage";
import type { PickedPhoto } from "@/lib/photoSource";
import CutoutRefine from "./CutoutRefine";
import PhotoPicker from "./PhotoPicker";

const CHECKER = { backgroundImage: "repeating-conic-gradient(#c9c9c9 0% 25%, #ffffff 0% 50%)", backgroundSize: "20px 20px" };

type Picked = Subject & { on: boolean; refined: Mask | null };

// 사진 한 장 → AI가 대상 인식(여럿이면 고르기) → 손으로 다듬기 → 스티커로 추가. 편집 화면 위에 뜨며, 편집 중인 내용은 건드리지 않는다.
export default function CutoutMaker({ onAdd, onClose }: { onAdd: (c: Cutout) => void; onClose: () => void }) {
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [subjects, setSubjects] = useState<Picked[] | null>(null);
  const [result, setResult] = useState<{ cut: Cutout; alpha: HTMLCanvasElement } | null>(null); // AI의 초기 결과
  const [refining, setRefining] = useState(false);
  const cut = result?.cut ?? null;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0); // "다시 시도"
  const job = useRef(0); // 늦게 끝난 이전 작업의 결과는 버린다

  // 사진을 고르면 피사체를 찾는다. 하나면 바로 오려 내고, 여럿이면 고르게 한다.
  useEffect(() => {
    if (!photo) return;
    const id = ++job.current;
    (async () => {
      setBusy("피사체를 찾는 중... (처음에는 도구를 내려받느라 시간이 걸려요)");
      setError(null);
      setSubjects(null);
      setResult(null);
      setRefining(false);
      try {
        const image = await loadImage(photo.src);
        const found = await detectSubjects(image);
        if (id !== job.current) return;
        const list: Picked[] = found.map((s) => ({ ...s, on: false, refined: null }));
        setImg(image);
        setSubjects(list);
        if (list.length === 1) await apply(image, list, list[0].id, id, true);
        else setBusy(null);
      } catch {
        if (id !== job.current) return;
        setBusy(null);
        setError("배경 제거 도구를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.");
      }
    })();
  }, [photo, attempt]);

  // 고른 대상을 바꾸고 미리보기를 다시 만든다.
  // open: 결과가 나오면 바로 다듬기 화면을 연다(대상이 하나뿐이거나 처음 직접 골랐을 때).
  async function apply(image: HTMLImageElement, list: Picked[], toggle: number, id: number, open = false) {
    setBusy("배경을 지우는 중...");
    setError(null);
    try {
      const next = await Promise.all(
        list.map(async (s) => {
          if (s.id !== toggle) return s;
          const on = !s.on;
          return { ...s, on, refined: on ? (s.refined ?? (await maskAt(image, s.x, s.y, s.mask))) : s.refined };
        }),
      );
      const masks = next.filter((s) => s.on && s.refined).map((s) => s.refined!);
      const alpha = masks.length ? makeAlpha(image, masks) : null;
      const made = alpha ? { alpha, cut: cutoutFromAlpha(image, alpha) } : null;
      if (id !== job.current) return;
      setSubjects(next);
      setResult(made);
      if (made && open) setRefining(true);
    } catch (e) {
      if (id !== job.current) return;
      setError(errorMessage(e));
      setResult(null);
    }
    if (id === job.current) setBusy(null);
  }

  function tap(e: React.MouseEvent<HTMLButtonElement>) {
    if (!img || !subjects || busy) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(0.999, Math.max(0, (e.clientY - r.top) / r.height));
    // 이미 찾은 대상의 영역을 눌렀으면 그 대상을 켜고 끈다. 아니면 누른 곳의 물건을 새 대상으로 더한다.
    const hit = subjects.find((s) => {
      const m = s.refined ?? s.mask;
      return m !== null && m.alpha[Math.floor(y * m.h) * m.w + Math.floor(x * m.w)] >= 0.5;
    });
    const list = hit ? subjects : [...subjects, { id: subjects.length + 1, label: "직접 고른 대상", x, y, area: 0, mask: null, on: false, refined: null }];
    void apply(img, list, hit ? hit.id : list.length, ++job.current, subjects.length === 0);
  }

  const reset = () => {
    job.current++;
    setPhoto(null);
    setImg(null);
    setSubjects(null);
    setResult(null);
    setRefining(false);
    setBusy(null);
    setError(null);
  };

  if (refining && img && result) return <CutoutRefine img={img} alpha={result.alpha} onBack={() => setRefining(false)} onAdd={onAdd} />;

  return (
    <div role="dialog" aria-label="사진 추가하기" className="fixed inset-0 z-40 overflow-y-auto bg-background px-4 pb-8">
      <div className="mx-auto max-w-md">
        <div className="flex h-16 items-center justify-between">
          <h2 className="text-lg font-extrabold">사진 추가하기</h2>
          <button type="button" onClick={onClose} className="h-11 px-3 font-bold">
            닫기
          </button>
        </div>
        {!photo ? (
          <PhotoPicker onPick={setPhoto} />
        ) : (
          <div className="flex flex-col gap-3">
            <p role="status" className="text-sm font-bold">
              {busy ?? (subjects ? (subjects.some((s) => s.on) ? "남길 대상을 눌러 더하거나 뺄 수 있어요." : "남길 대상을 눌러 주세요.") : "")}
            </p>
            <div className="relative mx-auto w-full" style={{ maxWidth: `calc(40dvh * ${photo.ratio})` }}>
              <button type="button" onClick={tap} aria-label="남길 대상 고르기" disabled={!subjects || Boolean(busy)} className="block w-full">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.src} alt="고른 사진" className="block w-full" />
              </button>
              {subjects?.map((s) => (
                <span
                  key={s.id}
                  data-subject
                  className={`pointer-events-none absolute flex h-8 min-w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center whitespace-nowrap rounded-full border-2 border-white px-2 text-xs font-bold ${s.on ? "bg-white text-black" : "bg-black/65 text-white"}`}
                  style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%` }}
                >
                  {s.on ? "✓ " : ""}
                  {s.label}
                </span>
              ))}
            </div>
            {cut && (
              <figure className="flex flex-col items-center gap-1">
                <div className="flex w-full justify-center rounded-[12px] p-2" style={CHECKER}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cut.src} alt="배경을 지운 미리보기" className="max-h-[30dvh] max-w-full object-contain" />
                </div>
                <figcaption className="text-xs" style={{ color: "var(--gray-text)" }}>
                  바둑판 무늬는 투명한 부분이에요.
                </figcaption>
              </figure>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <button type="button" onClick={reset} className="h-12 rounded-full border text-sm font-bold">
                다른 사진
              </button>
              {error && !cut ? (
                <button type="button" onClick={() => setAttempt((n) => n + 1)} className="h-12 rounded-full bg-foreground text-sm font-bold text-background">
                  다시 시도
                </button>
              ) : (
                <button type="button" disabled={!cut || Boolean(busy)} onClick={() => setRefining(true)} className="h-12 rounded-full bg-foreground text-sm font-bold text-background disabled:opacity-50">
                  누끼 다듬기
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
