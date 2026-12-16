"use client";

import { useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/errors";
import { NO_FIT, cropHalf, drawPair, loadImage, type Fit } from "@/lib/halfImage";
import DualShot from "./DualShot";

type Pose = "free" | "heart";
type Draft = { shotId: string; photoId: string; resultId: string; src: string; fit: Fit };

// 미리보기 위의 가이드(저장되지 않는다). 왼쪽 컷의 사람은 화면 오른쪽이 친구와 맞닿는다.
function Guide({ side, pose }: { side: "left" | "right"; pose: Pose }) {
  const seam = side === "left" ? "right" : "left";
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-[6]" data-guide data-seam={seam}>
      <div className="absolute inset-0 border-2 border-white/70" />
      <div className={`absolute inset-y-0 w-1.5 bg-white ${seam === "right" ? "right-0" : "left-0"}`} />
      <span className={`absolute top-16 rounded-full bg-black/65 px-3 py-1 text-xs font-bold text-white ${seam === "right" ? "right-3" : "left-3"}`}>
        {seam === "right" ? "친구 사진과 맞닿는 쪽 →" : "← 친구 사진과 맞닿는 쪽"}
      </span>
      {pose === "heart" && (
        <>
          {/* 두 사람의 반쪽이 같은 높이(62%)에서 가운데 선을 사이에 두고 만난다 */}
          <svg
            viewBox="0 0 50 90"
            data-half-heart={side}
            className={`absolute h-[30%] ${seam === "right" ? "right-0" : "left-0"}`}
            style={{ top: "47%", transform: side === "right" ? "scaleX(-1)" : undefined }}
          >
            <path d="M50 22C42 4 6 6 6 34c0 24 30 40 44 50" fill="none" stroke="#fff" strokeWidth="3.5" strokeDasharray="7 5" strokeLinecap="round" />
          </svg>
          <p className="absolute inset-x-3 top-[80%] rounded-[12px] bg-black/65 px-3 py-2 text-center text-xs font-bold text-white">
            {seam === "right" ? "화면 오른쪽으로" : "화면 왼쪽으로"} 손을 뻗어 반쪽 하트를 만들어 주세요
          </p>
        </>
      )}
    </div>
  );
}

function readDraft(key: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(key) ?? "null") as Draft | null;
    return d?.src && d.shotId ? d : null;
  } catch {
    return null;
  }
}

// 내 반쪽을 찍고(전면 카메라), 확인 화면에서 위치·확대를 맞춘 뒤 보낸다.
// 보내기 전의 사진은 기기에 잠시 보관해서, 업로드에 실패하거나 앱을 다시 열어도 그대로 이어서 다시 보낼 수 있다.
export default function HalfCapture({
  side,
  friendName,
  draftKey,
  leftSrc,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  side: "left" | "right";
  friendName: string;
  draftKey: string;
  leftSrc?: string; // 받는 사람: 먼저 온 왼쪽 컷
  submitLabel: string;
  onSubmit: (d: { shotId: string; photoId: string; resultId: string; image: Blob }) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(() => readDraft(draftKey));
  const [pose, setPose] = useState<Pose>("free");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sending = useRef(false);

  function save(d: Draft | null) {
    setDraft(d);
    try {
      if (d) localStorage.setItem(draftKey, JSON.stringify(d));
      else localStorage.removeItem(draftKey);
    } catch {
      // 저장 공간이 없으면 이 화면에 있는 동안만 보관한다.
    }
  }

  const src = draft?.src;
  const fit = draft?.fit ?? NO_FIT;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !src) return;
    let cancelled = false;
    (async () => {
      const [mine, left] = await Promise.all([loadImage(src), leftSrc ? loadImage(leftSrc) : null]);
      if (cancelled) return;
      const me = { img: mine, fit };
      if (side === "left") drawPair(canvas, me, null);
      else drawPair(canvas, left && { img: left, fit: NO_FIT }, me);
    })().catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [src, fit, leftSrc, side]);

  if (!draft) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 py-6">
        <DualShot
          half={{
            header: (
              <div className="flex flex-col items-end text-xs font-bold">
                <span className="text-base">{side === "left" ? "왼쪽 컷" : "오른쪽 컷"}</span>
                <span style={{ color: "var(--gray-text)" }}>{friendName}</span>
                <button type="button" onClick={onCancel} className="min-h-8 underline">
                  취소
                </button>
              </div>
            ),
            overlay: <Guide side={side} pose={pose} />,
            footer: (
              <div role="radiogroup" aria-label="포즈" className="flex flex-col gap-1">
                {(["free", "heart"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={pose === p}
                    onClick={() => setPose(p)}
                    className={`min-h-11 rounded-full border px-3 text-xs font-bold ${pose === p ? "bg-foreground text-background" : ""}`}
                  >
                    {p === "free" ? "자유" : "손하트"}
                  </button>
                ))}
              </div>
            ),
            onShot: (dataUrl) => {
              setError(null);
              save({ shotId: crypto.randomUUID(), photoId: crypto.randomUUID(), resultId: crypto.randomUUID(), src: dataUrl, fit: NO_FIT });
            },
          }}
        />
      </main>
    );
  }

  // 위치를 바꾸면 올릴 파일이 달라지므로 파일 이름을 새로 만든다(같은 촬영 번호는 그대로).
  const adjust = (patch: Partial<Fit>) => save({ ...draft, fit: { ...draft.fit, ...patch }, photoId: crypto.randomUUID(), resultId: crypto.randomUUID() });

  async function submit() {
    if (sending.current || !draft) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const image = await cropHalf(await loadImage(draft.src), draft.fit);
      await onSubmit({ shotId: draft.shotId, photoId: draft.photoId, resultId: draft.resultId, image });
      try {
        localStorage.removeItem(draftKey);
      } catch {
        // 지우지 못해도 같은 촬영 번호라 두 번 보내지지 않는다.
      }
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      sending.current = false;
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-4 py-4">
      <h1 className="text-lg font-extrabold">{side === "left" ? "내 반쪽 확인" : "두 반쪽 확인"}</h1>
      <canvas ref={canvasRef} data-pair aria-label="좌우 사진 미리보기" className="block aspect-[3/2] w-full rounded-[12px]" />
      <p className="text-xs" style={{ color: "var(--gray-text)" }}>
        {side === "left" ? `내 사진은 왼쪽 칸이에요. 오른쪽은 ${friendName}이(가) 채워요.` : "오른쪽 칸이 내 사진이에요."}
      </p>
      {(
        [
          ["zoom", "확대", 1, 2],
          ["x", "좌우", -1, 1],
          ["y", "위아래", -1, 1],
        ] as const
      ).map(([key, label, min, max]) => (
        <label key={key} className="flex min-h-11 items-center gap-3 text-sm">
          <span className="w-12 flex-none">{label}</span>
          <input type="range" min={min} max={max} step={0.05} value={draft.fit[key]} disabled={busy} onChange={(e) => adjust({ [key]: Number(e.target.value) })} aria-label={`내 사진 ${label}`} className="min-w-0 flex-1" />
        </label>
      ))}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="mt-auto grid grid-cols-2 gap-3">
        <button type="button" disabled={busy} onClick={() => save(null)} className="h-12 rounded-full border text-sm font-bold disabled:opacity-50">
          다시 찍기
        </button>
        <button type="button" disabled={busy} onClick={() => void submit()} className="h-12 rounded-full bg-foreground text-sm font-bold text-background disabled:opacity-50">
          {busy ? "보내는 중..." : error ? `다시 ${submitLabel}` : submitLabel}
        </button>
      </div>
    </main>
  );
}
