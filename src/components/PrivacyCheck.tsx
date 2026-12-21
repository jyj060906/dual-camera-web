"use client";

import { useEffect, useState } from "react";
import { applyMosaic, loadImage, scanPhoto, type Facing, type Region, type Slot } from "@/lib/privacy";
import { applyPixelFixes, brightenForDetection, measureWith, needsPixelFix, noFixes, previewFixed, runAgent, MAX_ATTEMPTS, type AgentResult, type Fixes, type Issue } from "@/lib/agent";
import { saveRecord, type AgentRecord } from "@/lib/agentLog";
import { brightenTo, type Quality } from "@/lib/quality";

type ItemIssue = "dark" | "blur" | "color";

export type PrivacyResult = {
  /** 모자이크·색 보정을 반영한 사진. 고칠 것이 없으면 처음 사진 그대로다. */
  photos: Record<Slot, string>;
  /** 점검 결과 기록: 찾은 것과 사용자가 정한 처리 */
  found: (Region & { decision: "mask" | "keep" })[];
  /** 점검을 하지 못하고 넘어갔는지 */
  skipped: boolean;
  /** 어둡다고 판단되어 "밝게 하기"를 고른 사진의 편집기 밝기 값(%) */
  brighten: Partial<Record<Slot, number>>;
  /** 흔들렸다고 판단되어 "다시 찍기"를 고른 사진 */
  retake: Slot[];
  /** 밝기·선명도·색감 점검 결과 기록 */
  quality: { slot: Slot; brightness: number; sharpness: number; issue: ItemIssue; decision: "fix" | "keep" | "retake" }[];
};

type QualityItem = { id: string; slot: Slot; issue: ItemIssue; q: Quality };
const none = (): Pick<PrivacyResult, "brighten" | "retake" | "quality"> => ({ brighten: {}, retake: [], quality: [] });

type Phase =
  | { name: "scanning"; step: string }
  | { name: "review"; regions: Region[]; items: QualityItem[]; size: Record<Slot, { w: number; h: number }>; agent: AgentResult | null }
  | { name: "error"; message: string }
  | { name: "applying" };

const SLOT_LABEL: Record<Slot, string> = { big: "첫 번째 사진", small: "두 번째 사진" };

function describe(i: Issue): string {
  switch (i.type) {
    case "privacy":
      return `${SLOT_LABEL[i.slot]}: ${i.label}${i.likely ? "" : " (확실하지 않음)"}`;
    case "dark":
      return `${SLOT_LABEL[i.slot]}: 어두움(평균 밝기 ${i.brightness}/255)`;
    case "blur":
      return `${SLOT_LABEL[i.slot]}: 흔들림(선명도 ${i.sharpness})`;
    case "color_mismatch":
      return `앞·뒤 사진 색감 차이(밝기 ${i.brightnessDiff}, 색 온도 ${i.warmthDiff})`;
  }
}

const ACTION_LABEL = { mosaic: "가리기", brighten: "밝기 곡선(감마)으로 밝게 하기", lift_shadows: "밝기 값 더 올리기", match_color: "색감 맞추기", retake: "다시 찍기 권하기", ask_user: "사용자에게 묻기" } as const;

/** 사용자가 고른 것만 골라 적용할 수정 상태를 만든다. */
function chosenFixes(items: QualityItem[], decision: Record<string, string>, fx: Fixes): Fixes {
  const out = noFixes();
  for (const it of items) {
    if (decision[it.id] !== "fix") continue;
    if (it.issue === "dark") {
      out.brightness[it.slot] = fx.brightness[it.slot];
      out.gamma[it.slot] = fx.gamma[it.slot];
    }
    if (it.issue === "color") {
      out.rgbGain[it.slot] = fx.rgbGain[it.slot];
      out.gamma[it.slot] = fx.gamma[it.slot];
    }
  }
  return out;
}

// 꾸미기 전에 사진을 점검한다. 위치는 인식 도구가 찾고, 어떤 작업을 할지는 에이전트(AI)가 골라 고친 뒤 다시 확인한다(최대 3회).
// 애매한 것과 흔들림은 사용자에게 묻고, 원본과 수정본을 나란히 보여 준다.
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
  const [previews, setPreviews] = useState<Partial<Record<Slot, string>>>({});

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
          // 두 사진 모두 같은 순서: 밝기 점검 → 어두우면 밝게 한 사본 → 얼굴·글자 인식. 어두우면 인식이 놓친다.
          if (!cancelled) setPhase({ name: "scanning", step: `${SLOT_LABEL[slot]}의 밝기를 확인하는 중` });
          const det = await brightenForDetection(photos[slot]).catch(() => ({ src: photos[slot], brightened: false, brightness: 0 }));
          const found = await scanPhoto({
            slot,
            src: det.src,
            // 전면 사진의 얼굴은 본인이라 묻지 않는다. 후면 사진의 얼굴은 모두 묻는다.
            faces: facings[slot] === "environment",
            onStep: (s) =>
              !cancelled &&
              setPhase({ name: "scanning", step: `${SLOT_LABEL[slot]}에서 ${s === "face" ? "얼굴" : "글자"}을 찾는 중` }),
          });
          regions.push(...found);
        }
        // 에이전트: 점검 → 작업 선택 → 수정 → 재확인. 계산이 안 되면 개인정보 점검만 한다.
        let agent: AgentResult | null = null;
        try {
          agent = await runAgent({
            regions: regions.filter((r) => !r.generic).map((r) => ({ id: r.id, slot: r.slot, kind: r.kind, label: r.label, likely: r.likely })),
            measure: (f) => measureWith(photos, f),
            onStep: (t) => !cancelled && setPhase({ name: "scanning", step: `에이전트가 ${t}` }),
          });
        } catch (e) {
          console.warn("에이전트 실행 실패", e);
        }
        if (cancelled) return;
        const items: QualityItem[] = [];
        for (const i of agent?.initial ?? []) {
          if (i.type === "dark") items.push({ id: `${i.slot}-dark`, slot: i.slot, issue: "dark", q: agent!.measure0.quality[i.slot] });
          if (i.type === "blur") items.push({ id: `${i.slot}-blur`, slot: i.slot, issue: "blur", q: agent!.measure0.quality[i.slot] });
          if (i.type === "color_mismatch") {
            const sl = agent!.fixes.colorTarget;
            items.push({ id: `${sl}-color`, slot: sl, issue: "color", q: agent!.measure0.quality[sl] });
          }
        }
        // 에이전트가 고른 것을 미리 골라 둔다. 개인정보인지 확실하지 않은 것과 흔들림은 사용자가 정한다.
        const fx = agent?.fixes;
        const masked = new Set(fx?.masked ?? regions.filter((r) => r.likely).map((r) => r.id));
        setDecision({
          ...Object.fromEntries(regions.filter((r) => masked.has(r.id)).map((r) => [r.id, "mask" as const])),
          ...Object.fromEntries(
            items.map((it) => {
              if (!fx) return [it.id, "keep" as const];
              const fixed =
                it.issue === "dark"
                  ? fx.brightness[it.slot] > 100 || fx.gamma[it.slot] > 1
                  : it.issue === "color"
                    ? needsPixelFix(fx, it.slot)
                    : false;
              return [it.id, fixed ? ("fix" as const) : ("keep" as const)];
            }),
          ),
        });
        if (regions.filter((r) => !r.generic).length === 0 && items.length === 0) {
          void saveRecord(makeRecord(agent, []), photos);
          onDone({ photos, found: [], skipped: false, ...none() });
          return;
        }
        setPhase({ name: "review", regions, items, size, agent });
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

  // 전·후 비교: 지금 고른 것을 적용한 수정본 미리보기를 만든다.
  useEffect(() => {
    if (phase.name !== "review") return;
    let dead = false;
    (async () => {
      const fx = chosenFixes(phase.items, decision, phase.agent?.fixes ?? noFixes());
      const out: Partial<Record<Slot, string>> = {};
      for (const slot of ["big", "small"] as Slot[]) {
        const regions = phase.regions.filter((r) => r.slot === slot && decision[r.id] === "mask").map((r) => ({ kind: r.kind, box: r.box }));
        try {
          out[slot] = await previewFixed(photos[slot], { rgbGain: fx.rgbGain[slot], gamma: fx.gamma[slot], brightness: fx.brightness[slot], regions });
        } catch (e) {
          console.warn("미리보기 실패", e);
        }
      }
      if (!dead) setPreviews(out);
    })();
    return () => {
      dead = true;
    };
  }, [phase, decision, photos]);

  function makeRecord(agent: AgentResult | null, decisions: AgentRecord["decisions"]): AgentRecord {
    return {
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      source: agent?.source ?? "none",
      attempts: agent?.attempts ?? [],
      decisions,
      retries: Math.max(0, (agent?.attempts.length ?? 1) - 1),
      gaveUp: agent?.gaveUp ?? false,
      open: agent?.open ?? [],
    };
  }

  async function finish(regions: Region[], items: QualityItem[], agent: AgentResult | null) {
    const retake = items.filter((it) => it.issue === "blur" && decision[it.id] === "retake").map((it) => it.slot);
    const quality = items.map((it) => ({
      slot: it.slot,
      brightness: it.q.brightness,
      sharpness: it.q.sharpness,
      issue: it.issue,
      decision: it.issue === "blur" ? (decision[it.id] === "retake" ? ("retake" as const) : ("keep" as const)) : decision[it.id] === "fix" ? ("fix" as const) : ("keep" as const),
    }));
    const decisions = [
      ...regions.filter((r) => !r.generic).map((r) => ({ what: `${SLOT_LABEL[r.slot]} ${r.label}`, choice: decision[r.id] === "mask" ? "가리기" : "그대로" })),
      ...items.map((it) => ({ what: `${SLOT_LABEL[it.slot]} ${it.issue === "dark" ? "어두움" : it.issue === "blur" ? "흔들림" : "색감 차이"}`, choice: decision[it.id] === "fix" ? "고침" : decision[it.id] === "retake" ? "다시 찍기" : "그대로" })),
    ];
    // 다시 찍기를 골랐으면 다른 처리는 하지 않고 바로 촬영으로 돌아간다.
    if (retake.length > 0) {
      void saveRecord(makeRecord(agent, decisions), photos);
      onDone({ photos, found: [], skipped: false, brighten: {}, retake, quality });
      return;
    }
    const fx = chosenFixes(items, decision, agent?.fixes ?? noFixes());
    const brighten: Partial<Record<Slot, number>> = {};
    for (const it of items) if (it.issue === "dark" && decision[it.id] === "fix" && fx.brightness[it.slot] > 100) brighten[it.slot] = fx.brightness[it.slot];
    // 에이전트가 계산한 값이 없는 예전 경로(점검 실패)에서는 밝기 값만 따로 계산한다.
    if (!agent) for (const it of items) if (it.issue === "dark" && decision[it.id] === "fix") brighten[it.slot] = brightenTo(it.q);
    setPhase({ name: "applying" });
    const next = { ...photos };
    const found = regions.map((r) => ({ ...r, decision: decision[r.id] === "mask" ? ("mask" as const) : ("keep" as const) }));
    for (const slot of ["big", "small"] as Slot[]) {
      next[slot] = await applyPixelFixes(next[slot], fx, slot);
      const masks = found.filter((r) => r.slot === slot && r.decision === "mask").map((r) => ({ kind: r.kind, box: r.box }));
      if (masks.length) next[slot] = await applyMosaic(next[slot], masks);
    }
    void saveRecord(makeRecord(agent, decisions), photos);
    onDone({ photos: next, found, skipped: false, brighten, retake: [], quality });
  }

  if (phase.name === "scanning" || phase.name === "applying") {
    return (
      <div className="flex flex-col gap-2 py-10 text-center text-sm" role="status">
        <p className="font-medium">{phase.name === "applying" ? "적용하는 중..." : "사진을 점검하는 중..."}</p>
        <p style={{ color: "var(--gray-text)" }}>
          {phase.name === "applying" ? "" : phase.step}
          <br />
          처음에는 점검 도구를 내려받느라 시간이 걸릴 수 있어요. 사진은 기기 밖으로 나가지 않아요. 에이전트에게는 점검 결과의 숫자만 보내요.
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
          onClick={() => onDone({ photos, found: [], skipped: true, ...none() })}
          className="h-11 border"
        >
          점검 없이 계속하기
        </button>
      </div>
    );
  }

  const { regions, items, size, agent } = phase;
  // 다시 찍기를 고른 사진이 있으면 그 사진을 새로 찍을 것이므로 다른 곳은 정하지 않아도 된다.
  const retaking = items.some((it) => decision[it.id] === "retake");
  const undecided = retaking ? 0 : regions.filter((r) => !r.generic && !decision[r.id]).length;
  // 개인정보로 보이지 않는 일반 글자는 "글자 전부 가리기"를 눌렀을 때만 가린다.
  const generics = regions.filter((r) => r.generic);
  const allMasked = generics.length > 0 && generics.every((r) => decision[r.id] === "mask");

  return (
    <div className="flex flex-col gap-4" aria-label="사진 점검 결과">
      <p className="text-sm" style={{ color: "var(--gray-text)" }}>
        {agent && agent.attempts.length > 0 ? "에이전트가 점검하고 고쳐 봤어요. 아래 수정본을 보고 원하는 대로 정해 주세요." : "확인할 곳을 찾았어요. 하나씩 정해 주세요."}
      </p>
      {agent && agent.attempts.length > 0 && (
        <details className="border p-3 text-sm" aria-label="에이전트 판단 기록">
          <summary className="cursor-pointer font-medium">
            에이전트는 어떻게 판단했나요? ({agent.attempts.length}회 시도 · {agent.source === "claude" ? "Claude가 작업을 골랐어요" : "AI를 쓸 수 없어 규칙으로 골랐어요"})
          </summary>
          <ol className="mt-2 flex flex-col gap-3">
            {agent.attempts.map((a) => (
              <li key={a.n}>
                <p className="font-bold">
                  {a.n}번째 시도 <span className="font-normal" style={{ color: "var(--gray-text)" }}>· {a.source === "claude" ? "Claude" : "규칙"}</span>
                </p>
                <p className="text-xs" style={{ color: "var(--gray-text)" }}>본 것: {a.saw.map(describe).join(" / ")}</p>
                <ul className="mt-1 list-disc pl-5 text-[13px]">
                  {a.actions.map((x, k) => (
                    <li key={k}>
                      <b>{ACTION_LABEL[x.type]}</b> — {x.reason}
                    </li>
                  ))}
                </ul>
                <p className="text-xs" style={{ color: "var(--gray-text)" }}>다시 확인: 고칠 수 있는 문제 {a.remaining}개 남음</p>
              </li>
            ))}
          </ol>
          {agent.gaveUp && (
            <p className="mt-2 text-[13px] font-bold">{MAX_ATTEMPTS}번 시도해도 다 고치지 못해 멈췄어요. 아래 수정본을 보고 정해 주세요.</p>
          )}
        </details>
      )}
      <button
        type="button"
        onClick={() => setDecision((d) => Object.fromEntries(Object.keys(d).map((k) => [k, "keep" as const])))}
        className="h-10 border text-sm"
      >
        모두 원본 그대로
      </button>
      {(["big", "small"] as Slot[]).map((slot) => {
        const list = regions.filter((r) => r.slot === slot && !r.generic);
        const quality = items.filter((it) => it.slot === slot);
        const genericMasked = regions.some((r) => r.slot === slot && r.generic && decision[r.id] === "mask");
        if (list.length === 0 && quality.length === 0 && !genericMasked) return null;
        const { w, h } = size[slot];
        return (
          <section key={slot} className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{SLOT_LABEL[slot]}</h3>
            {/* 원본과 수정본을 나란히 보여 준다. 고르는 즉시 수정본에 결과가 보인다(가리기는 테두리 없이 흐리게 처리). */}
            <div className="grid grid-cols-2 gap-2" aria-label={`${SLOT_LABEL[slot]} 전·후 비교`}>
              <figure className="flex flex-col gap-1 text-center text-xs">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photos[slot]} alt={`${SLOT_LABEL[slot]} 원본`} className="block w-full bg-soft" />
                <figcaption>원본</figcaption>
              </figure>
              <figure className="flex flex-col gap-1 text-center text-xs">
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={previews[slot] ?? photos[slot]} alt={`${SLOT_LABEL[slot]} 수정본`} className="block w-full bg-soft" />
                  {list.map((r, i) => (
                    <span
                      key={r.id}
                      aria-hidden
                      className={`absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-bold ${decision[r.id] ? "bg-foreground text-background" : "border border-foreground bg-background text-foreground"}`}
                      style={{ left: `${((r.box.x + r.box.w / 2) / w) * 100}%`, top: `${((r.box.y + r.box.h / 2) / h) * 100}%` }}
                    >
                      {i + 1}
                    </span>
                  ))}
                </div>
                <figcaption>수정본 (고른 대로)</figcaption>
              </figure>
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
                const pair: readonly ["fix" | "retake", string] = it.issue === "dark" ? ["fix", "밝게 하기"] : it.issue === "color" ? ["fix", "색감 맞추기"] : ["retake", "다시 찍기"];
                return (
                  <li key={it.id} className="flex items-center justify-between gap-2">
                    <span>
                      {it.issue === "dark" ? "사진이 어두워요" : it.issue === "color" ? "앞·뒤 사진의 밝기·색감이 달라요" : "사진이 흔들렸거나 흐릿해요"}
                      <span className="block text-xs" style={{ color: "var(--gray-text)" }}>
                        {it.issue === "dark" ? `평균 밝기 ${Math.round(it.q.brightness)} / 255` : it.issue === "color" ? `${SLOT_LABEL[it.slot]}을 다른 사진의 밝기·색 온도에 맞춰요` : `선명도 ${Math.round(it.q.sharpness)}`}
                      </span>
                    </span>
                    <span className="flex gap-1" role="radiogroup" aria-label={`${SLOT_LABEL[slot]} ${it.issue === "dark" ? "어두움" : it.issue === "color" ? "색감" : "흔들림"}`}>
                      {[pair, ["keep", "그대로"] as const].map(([d, label]) => (
                        <button
                          key={d}
                          role="radio"
                          aria-checked={decision[it.id] === d}
                          onClick={() => setDecision((m) => ({ ...m, [it.id]: d }))}
                          className={`h-9 flex-none whitespace-nowrap border px-3 ${decision[it.id] === d ? "border-foreground bg-foreground text-background" : ""}`}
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
        onClick={() => finish(regions, items, agent)}
        disabled={undecided > 0}
        className="h-12 bg-foreground font-medium text-background disabled:opacity-50"
      >
        {undecided > 0 ? `${undecided}곳을 정해 주세요` : retaking ? "다시 찍기" : "꾸미기"}
      </button>
    </div>
  );
}
