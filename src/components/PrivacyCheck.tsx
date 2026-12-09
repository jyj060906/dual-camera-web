"use client";

import { useEffect, useState } from "react";
import { applyMosaic, loadImage, scanPhoto, type Facing, type Region, type Slot } from "@/lib/privacy";

export type PrivacyResult = {
  /** 모자이크를 반영한 사진. 가릴 것이 없으면 처음 사진 그대로다. */
  photos: Record<Slot, string>;
  /** 점검 결과 기록: 찾은 것과 사용자가 정한 처리 */
  found: (Region & { decision: "mask" | "keep" })[];
  /** 점검을 하지 못하고 넘어갔는지 */
  skipped: boolean;
};

type Phase =
  | { name: "scanning"; step: string }
  | { name: "review"; regions: Region[]; size: Record<Slot, { w: number; h: number }> }
  | { name: "error"; message: string }
  | { name: "applying" };

const SLOT_LABEL: Record<Slot, string> = { big: "첫 번째 사진", small: "두 번째 사진" };

// 꾸미기 전에 사진 속 얼굴·개인정보 글자를 찾고, 가릴지 사용자에게 묻는다.
export default function PrivacyCheck({
  photos,
  facings,
  onDone,
}: {
  photos: Record<Slot, string>;
  facings: Record<Slot, Facing>;
  onDone: (r: PrivacyResult) => void;
}) {
  const [phase, setPhase] = useState<Phase>({ name: "scanning", step: "준비하는 중" });
  const [decision, setDecision] = useState<Record<string, "mask" | "keep">>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const slots: Slot[] = ["big", "small"];
        const size = {} as Record<Slot, { w: number; h: number }>;
        const regions: Region[] = [];
        for (const slot of slots) {
          const img = await loadImage(photos[slot]);
          size[slot] = { w: img.naturalWidth, h: img.naturalHeight };
          const found = await scanPhoto({
            slot,
            src: photos[slot],
            // 전면 사진의 얼굴은 본인이라 묻지 않는다. 후면 사진의 얼굴은 모두 묻는다.
            faces: facings[slot] === "environment",
            onStep: (s) =>
              !cancelled &&
              setPhase({ name: "scanning", step: `${SLOT_LABEL[slot]}에서 ${s === "face" ? "얼굴" : "글자"}을 찾는 중` }),
          });
          regions.push(...found);
        }
        if (cancelled) return;
        // 개인정보일 가능성이 큰 것은 가리기를 미리 골라 두고, 나머지는 사용자가 정한다.
        setDecision(Object.fromEntries(regions.filter((r) => r.likely).map((r) => [r.id, "mask" as const])));
        if (regions.length === 0) {
          onDone({ photos, found: [], skipped: false });
          return;
        }
        setPhase({ name: "review", regions, size });
      } catch (e) {
        if (!cancelled) {
          console.warn("개인정보 점검 실패", e);
          setPhase({ name: "error", message: "점검 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요." });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // 점검은 이 화면이 열릴 때 한 번만 한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function finish(regions: Region[]) {
    setPhase({ name: "applying" });
    const next = { ...photos };
    const found = regions.map((r) => ({ ...r, decision: decision[r.id] ?? ("keep" as const) }));
    for (const slot of ["big", "small"] as Slot[]) {
      const boxes = found.filter((r) => r.slot === slot && r.decision === "mask").map((r) => r.box);
      if (boxes.length) next[slot] = await applyMosaic(photos[slot], boxes);
    }
    onDone({ photos: next, found, skipped: false });
  }

  if (phase.name === "scanning" || phase.name === "applying") {
    return (
      <div className="flex flex-col gap-2 py-10 text-center text-sm" role="status">
        <p className="font-medium">{phase.name === "applying" ? "가리는 중..." : "개인정보를 점검하는 중..."}</p>
        <p style={{ color: "var(--gray-text)" }}>
          {phase.name === "applying" ? "" : phase.step}
          <br />
          처음에는 점검 도구를 내려받느라 시간이 걸릴 수 있어요. 사진은 기기 밖으로 나가지 않아요.
        </p>
      </div>
    );
  }

  if (phase.name === "error") {
    return (
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-red-500">{phase.message}</p>
        <p style={{ color: "var(--gray-text)" }}>점검 없이 계속하면 얼굴이나 개인정보가 가려지지 않은 채로 올라갈 수 있어요.</p>
        <button
          onClick={() => onDone({ photos, found: [], skipped: true })}
          className="h-11 border"
        >
          점검 없이 계속하기
        </button>
      </div>
    );
  }

  const { regions, size } = phase;
  const undecided = regions.filter((r) => !decision[r.id]).length;

  return (
    <div className="flex flex-col gap-4" aria-label="개인정보 점검 결과">
      <p className="text-sm" style={{ color: "var(--gray-text)" }}>
        가릴 만한 곳을 찾았어요. 하나씩 가릴지 정해 주세요.
      </p>
      {(["big", "small"] as Slot[]).map((slot) => {
        const list = regions.filter((r) => r.slot === slot);
        if (list.length === 0) return null;
        const { w, h } = size[slot];
        return (
          <section key={slot} className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{SLOT_LABEL[slot]}</h3>
            <div className="relative mx-auto w-[min(100%,calc(46dvh*0.75))] bg-soft">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photos[slot]} alt={SLOT_LABEL[slot]} className="block w-full" />
              {list.map((r, i) => (
                <div
                  key={r.id}
                  aria-hidden
                  className={`absolute border-2 ${decision[r.id] === "mask" ? "border-foreground bg-foreground/60" : decision[r.id] === "keep" ? "border-white/80" : "border-dashed border-foreground"}`}
                  style={{
                    left: `${(r.box.x / w) * 100}%`,
                    top: `${(r.box.y / h) * 100}%`,
                    width: `${(r.box.w / w) * 100}%`,
                    height: `${(r.box.h / h) * 100}%`,
                  }}
                >
                  <span className="absolute -left-0.5 -top-5 bg-foreground px-1 text-[11px] text-background">{i + 1}</span>
                </div>
              ))}
            </div>
            <ul className="flex flex-col gap-2 text-sm">
              {list.map((r, i) => (
                <li key={r.id} className="flex items-center justify-between gap-2">
                  <span>
                    {i + 1}. {r.label}
                    {!decision[r.id] && <span style={{ color: "var(--gray-text)" }}> · 가릴까요?</span>}
                  </span>
                  <span className="flex gap-1" role="radiogroup" aria-label={`${i + 1}번 ${r.label}`}>
                    {(["mask", "keep"] as const).map((d) => (
                      <button
                        key={d}
                        role="radio"
                        aria-checked={decision[r.id] === d}
                        onClick={() => setDecision((m) => ({ ...m, [r.id]: d }))}
                        className={`h-9 border px-3 ${decision[r.id] === d ? "border-foreground bg-foreground text-background" : ""}`}
                      >
                        {d === "mask" ? "가리기" : "그대로"}
                      </button>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <button
        onClick={() => finish(regions)}
        disabled={undecided > 0}
        className="h-12 bg-foreground font-medium text-background disabled:opacity-50"
      >
        {undecided > 0 ? `${undecided}곳을 정해 주세요` : "꾸미기"}
      </button>
    </div>
  );
}
