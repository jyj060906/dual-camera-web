"use client";

import { useEffect, useState } from "react";
import { readLog, readOriginals, type AgentRecord } from "@/lib/agentLog";
import type { Issue } from "@/lib/agent";

const ACTION = { mosaic: "가리기", brighten: "밝기 곡선(감마)으로 밝게 하기", lift_shadows: "밝기 값 더 올리기", match_color: "색감 맞추기", retake: "다시 찍기 권하기", ask_user: "사용자에게 묻기" } as const;
const SLOT = { big: "첫 번째", small: "두 번째" } as const;

function issueText(i: Issue): string {
  if (i.type === "privacy") return `${SLOT[i.slot]} ${i.label}${i.likely ? "" : "(확실하지 않음)"}`;
  if (i.type === "dark") return `${SLOT[i.slot]} 사진 어두움(${i.brightness}/255)`;
  if (i.type === "blur") return `${SLOT[i.slot]} 사진 흔들림(${i.sharpness})`;
  return `앞·뒤 색감 차이(밝기 ${i.brightnessDiff}, 색 온도 ${i.warmthDiff})`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 에이전트가 사진마다 무엇을 보고 왜 그 작업을 골랐는지(기획서 2-3)와, 따로 보관한 원본 사진.
export default function AgentHistory() {
  const [log, setLog] = useState<AgentRecord[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLog(readLog());
  }, []);

  async function saveOriginals(r: AgentRecord) {
    const o = await readOriginals(r.id);
    if (!o) return setMsg("이 기록의 원본이 기기에 없어요.");
    download(o.big, `original-${r.at.slice(0, 10)}-first.jpg`);
    setTimeout(() => download(o.small, `original-${r.at.slice(0, 10)}-second.jpg`), 400);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(log, null, 2));
      setMsg("기록을 복사했어요.");
    } catch {
      setMsg("복사하지 못했어요.");
    }
  }

  if (!log) return null;
  if (log.length === 0) return <p className="text-sm">아직 점검 기록이 없어요. 사진을 찍으면 점검할 때마다 여기에 남아요.</p>;
  return (
    <div className="flex flex-col gap-4 text-sm">
      <p style={{ color: "var(--gray-text)" }}>이 기기에 최근 20번의 점검 기록과 수정 전 원본 사진을 보관해요. 다른 기기에는 없어요.</p>
      <button type="button" onClick={copy} className="h-10 border font-bold">기록 전체 복사(JSON)</button>
      {msg && <p role="status">{msg}</p>}
      <ol className="flex flex-col gap-4">
        {log.map((r) => (
          <li key={r.id} className="border p-3">
            <p className="font-bold">
              {new Date(r.at).toLocaleString("ko-KR")} {r.edited && <span className="ml-1 rounded-full bg-foreground px-2 py-0.5 text-[11px] text-background">편집됨</span>}
            </p>
            <p className="text-xs" style={{ color: "var(--gray-text)" }}>
              시도 {r.attempts.length}회 · 재시도 {r.retries}회 · {r.source === "claude" ? "Claude가 작업을 골랐어요" : r.source === "rules" ? "규칙으로 골랐어요" : "고칠 문제 없음"}
              {r.gaveUp ? " · 3회 후 멈춤" : ""}
            </p>
            {r.attempts.map((a) => (
              <div key={a.n} className="mt-2">
                <p className="font-bold">{a.n}번째 시도 ({a.source === "claude" ? "Claude" : "규칙"})</p>
                <p className="text-xs">본 것: {a.saw.map(issueText).join(" / ")}</p>
                <ul className="list-disc pl-5 text-[13px]">
                  {a.actions.map((x, k) => (
                    <li key={k}>
                      <b>{ACTION[x.type]}</b> — {x.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {r.decisions.length > 0 && (
              <p className="mt-2 text-xs">사용자 선택: {r.decisions.map((d) => `${d.what} → ${d.choice}`).join(" / ")}</p>
            )}
            <button type="button" onClick={() => saveOriginals(r)} className="mt-2 h-9 border px-3">원본 사진 저장</button>
          </li>
        ))}
      </ol>
    </div>
  );
}
