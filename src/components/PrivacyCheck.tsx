"use client";

import { useEffect, useState } from "react";
import { applyMosaic, loadImage, scanPhoto, type Facing, type Region, type Slot } from "@/lib/privacy";
import { analyzeQuality, brightenTo, issuesOf, type Quality, type QualityIssue } from "@/lib/quality";

export type PrivacyResult = {
  /** 모자이크를 반영한 사진. 가릴 것이 없으면 처음 사진 그대로다. */
  photos: Record<Slot, string>;
  /** 점검 결과 기록: 찾은 것과 사용자가 정한 처리 */
  found: (Region & { decision: "mask" | "keep" })[];
  /** 점검을 하지 못하고 넘어갔는지 */
  skipped: boolean;
  /** 어둡다고 판단되어 "밝게 하기"를 고른 사진의 편집기 밝기 값(%) */
  brighten: Partial<Record<Slot, number>>;
  /** 흔들렸다고 판단되어 "다시 찍기"를 고른 사진 */
  retake: Slot[];
  /** 밝기·선명도 점검 결과 기록 */
  quality: { slot: Slot; brightness: number; sharpness: number; issue: QualityIssue; decision: "fix" | "keep" | "retake" }[];
};

type QualityItem = { id: string; slot: Slot; issue: QualityIssue; q: Quality };
const none = (): Pick<PrivacyResult, "brighten" | "retake" | "quality"> => ({ brighten: {}, retake: [], quality: [] });

type Phase =
  | { name: "scanning"; step: string }
  | { name: "review"; regions: Region[]; items: QualityItem[]; size: Record<Slot, { w: number; h: number }> }
  | { name: "error"; message: string }
  | { name: "applying" };

const SLOT_LABEL: Record<Slot, string> = { big: "첫 번째 사진", small: "두 번째 사진" };

// 꾸미기 전에 사진을 점검한다: 개인정보 글자는 가릴지, 어둡거나 흔들린 사진은 밝게 할지·다시 찍을지 사용자에게 묻는다.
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
  const [decision, setDecision] = useState<Record<string, "mask" | "keep" | "fix" | "retake">>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const slots: Slot[] = ["big", "small"];
        const size = {} as Record<Slot, { w: number; h: number }>;
        const regions: Region[] = [];
        const items: QualityItem[] = [];
        for (const slot of slots) {
          const img = await loadImage(photos[slot]);
          size[slot] = { w: img.naturalWidth, h: img.naturalHeight };
          const found = await scanPhoto({
            slot,
            src: photos[slot],
            // 전면 사진의 얼굴은 본인이라 묻지 않는다. 후면 사진의 얼굴은 모두 찾아 가린다.
            faces: facings[slot] === "environment",
            onStep: (st) =>
              !cancelled && setPhase({ name: "scanning", step: `${SLOT_LABEL[slot]}에서 ${st === "face" ? "얼굴" : "글자"}을 찾는 중` }),
          });
          regions.push(...found);
          // 밝기와 선명도. 계산이 안 되면 이 점검만 건너뛴다(개인정보 점검은 그대로 한다).
          if (!cancelled) setPhase({ name: "scanning", step: `${SLOT_LABEL[slot]}의 밝기와 선명도를 확인하는 중` });
          try {
            const q = await analyzeQuality(photos[slot]);
            for (const issue of issuesOf(q)) items.push({ id: `${slot}-${issue}`, slot, issue, q });
          } catch (e) {
            console.warn("밝기·선명도 점검 실패", e);
          }
        }
        if (cancelled) return;
        // 개인정보일 가능성이 큰 것은 가리기를, 어두운 사진은 밝게 하기를 미리 골라 두고, 나머지는 사용자가 정한다.
        // 흔들린 사진은 고칠 수 없어서 기본은 그대로 두고, 다시 찍을지는 사용자가 고른다.
        setDecision({
          ...Object.fromEntries(regions.filter((r) => r.likely).map((r) => [r.id, "mask" as const])),
          ...Object.fromEntries(items.map((it) => [it.id, it.issue === "dark" ? ("fix" as const) : ("keep" as const)])),
        });
        if (regions.filter((r) => !r.generic).length === 0 && items.length === 0) {
          onDone({ photos, found: [], skipped: false, ...none() });
          return;
        }
        setPhase({ name: "review", regions, items, size });
      } catch (e) {
        if (!cancelled) {
          console.warn("사진 점검 실패", e);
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

  async function finish(regions: Region[], items: QualityItem[]) {
    const retake = items.filter((it) => it.issue === "blur" && decision[it.id] === "retake").map((it) => it.slot);
    const quality = items.map((it) => ({
      slot: it.slot,
      brightness: it.q.brightness,
      sharpness: it.q.sharpness,
      issue: it.issue,
      decision: it.issue === "dark" ? (decision[it.id] === "fix" ? ("fix" as const) : ("keep" as const)) : decision[it.id] === "retake" ? ("retake" as const) : ("keep" as const),
    }));
    // 다시 찍기를 골랐으면 다른 처리는 하지 않고 바로 촬영으로 돌아간다.
    if (retake.length > 0) {
      onDone({ photos, found: [], skipped: false, brighten: {}, retake, quality });
      return;
    }
    const brighten: Partial<Record<Slot, number>> = {};
    for (const it of items) if (it.issue === "dark" && decision[it.id] === "fix") brighten[it.slot] = brightenTo(it.q);
    setPhase({ name: "applying" });
    const next = { ...photos };
    const found = regions.map((r) => ({ ...r, decision: decision[r.id] === "mask" ? ("mask" as const) : ("keep" as const) }));
    for (const slot of ["big", "small"] as Slot[]) {
      const boxes = found.filter((r) => r.slot === slot && r.decision === "mask").map((r) => r.box);
      if (boxes.length) next[slot] = await applyMosaic(photos[slot], boxes);
    }
    onDone({ photos: next, found, skipped: false, brighten, retake: [], quality });
  }

  if (phase.name === "scanning" || phase.name === "applying") {
    return (
      <div className="flex flex-col gap-2 py-10 text-center text-sm" role="status">
        <p className="font-medium">{phase.name === "applying" ? "적용하는 중..." : "사진을 점검하는 중..."}</p>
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
        <p style={{ color: "var(--gray-text)" }}>점검 없이 계속하면 개인정보 글자가 가려지지 않은 채로 올라갈 수 있어요.</p>
        <button
          onClick={() => onDone({ photos, found: [], skipped: true, ...none() })}
          className="h-11 border"
        >
          점검 없이 계속하기
        </button>
      </div>
    );
  }

  const { regions, items, size } = phase;
  // 다시 찍기를 고른 사진이 있으면 그 사진을 새로 찍을 것이므로 다른 곳은 정하지 않아도 된다.
  const retaking = items.some((it) => decision[it.id] === "retake");
  const undecided = retaking ? 0 : regions.filter((r) => !r.generic && !decision[r.id]).length;
  const generics = regions.filter((r) => r.generic);
  const allMasked = generics.length > 0 && generics.every((r) => decision[r.id] === "mask");

  return (
    <div className="flex flex-col gap-4" aria-label="사진 점검 결과">
      <p className="text-sm" style={{ color: "var(--gray-text)" }}>
        확인할 곳을 찾았어요. 하나씩 정해 주세요.
      </p>
      {(["big", "small"] as Slot[]).map((slot) => {
        const list = regions.filter((r) => r.slot === slot && !r.generic);
        const genericList = regions.filter((r) => r.slot === slot && r.generic && decision[r.id] === "mask");
        const quality = items.filter((it) => it.slot === slot);
        if (list.length === 0 && quality.length === 0 && genericList.length === 0) return null;
        const { w, h } = size[slot];
        return (
          <section key={slot} className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{SLOT_LABEL[slot]}</h3>
            <div className="relative mx-auto w-[min(100%,calc(46dvh*0.75))] bg-soft">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photos[slot]} alt={SLOT_LABEL[slot]} className="block w-full" />
              {genericList.map((r) => (
                <div
                  key={r.id}
                  aria-hidden
                  className="absolute rounded-sm border border-white/70 backdrop-blur-md"
                  style={{ left: `${(r.box.x / w) * 100}%`, top: `${(r.box.y / h) * 100}%`, width: `${(r.box.w / w) * 100}%`, height: `${(r.box.h / h) * 100}%` }}
                />
              ))}
              {list.map((r, i) => (
                <div
                  key={r.id}
                  aria-hidden
                  className={`absolute border-2 ${decision[r.id] === "mask" ? "rounded-md border-white/70 backdrop-blur-md" : decision[r.id] === "keep" ? "border-white/80" : "border-dashed border-foreground"}`}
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
              {quality.map((it) => {
                const pair: readonly ["fix" | "retake", string] = it.issue === "dark" ? ["fix", "밝게 하기"] : ["retake", "다시 찍기"];
                return (
                  <li key={it.id} className="flex items-center justify-between gap-2">
                    <span>
                      {it.issue === "dark" ? "사진이 어두워요" : "사진이 흔들렸거나 흐릿해요"}
                      <span className="block text-xs" style={{ color: "var(--gray-text)" }}>
                        {it.issue === "dark" ? `평균 밝기 ${Math.round(it.q.brightness)} / 255` : `선명도 ${Math.round(it.q.sharpness)}`}
                      </span>
                    </span>
                    <span className="flex gap-1" role="radiogroup" aria-label={`${SLOT_LABEL[slot]} ${it.issue === "dark" ? "어두움" : "흔들림"}`}>
                      {[pair, ["keep", "그대로"] as const].map(([d, label]) => (
                        <button
                          key={d}
                          role="radio"
                          aria-checked={decision[it.id] === d}
                          onClick={() => setDecision((m) => ({ ...m, [it.id]: d }))}
                          className={`h-9 border px-3 ${decision[it.id] === d ? "border-foreground bg-foreground text-background" : ""}`}
                        >
                          {label}
                        </button>
                      ))}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {generics.length > 0 && (
        <button
          type="button"
          aria-pressed={allMasked}
          onClick={() => setDecision((m) => ({ ...m, ...Object.fromEntries(generics.map((r) => [r.id, allMasked ? ("keep" as const) : ("mask" as const)])) }))}
          className={`h-11 rounded-full border font-bold ${allMasked ? "bg-foreground text-background" : ""}`}
        >
          {allMasked ? "사진 속 글자 전부 가리는 중 (누르면 취소)" : "사진 속 글자 전부 가리기"}
        </button>
      )}
      <button
        onClick={() => finish(regions, items)}
        disabled={undecided > 0}
        className="h-12 bg-foreground font-medium text-background disabled:opacity-50"
      >
        {undecided > 0 ? `${undecided}곳을 정해 주세요` : retaking ? "다시 찍기" : "꾸미기"}
      </button>
    </div>
  );
}
