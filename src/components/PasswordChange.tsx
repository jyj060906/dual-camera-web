"use client";

import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { PASSWORD_MIN, getSupabase, idToEmail } from "@/lib/supabase";
import RequireLogin from "./RequireLogin";

const field = "h-12 w-full border border-foreground bg-background px-3 text-[16px]";

function Form({ username }: { username: string }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (!current) return setMsg({ ok: false, text: "현재 비밀번호를 입력해 주세요." });
    if (next.length < PASSWORD_MIN) return setMsg({ ok: false, text: `새 비밀번호는 ${PASSWORD_MIN}자 이상이어야 해요.` });
    if (next !== confirm) return setMsg({ ok: false, text: "새 비밀번호가 서로 달라요." });
    if (next === current) return setMsg({ ok: false, text: "현재 비밀번호와 다른 비밀번호를 입력해 주세요." });
    setBusy(true);
    try {
      const sb = getSupabase();
      // 현재 비밀번호를 먼저 확인한 뒤에 바꾼다.
      const check = await sb.auth.signInWithPassword({ email: idToEmail(username), password: current });
      if (check.error) return setMsg({ ok: false, text: "현재 비밀번호가 맞지 않아요." });
      const { error } = await sb.auth.updateUser({ password: next });
      if (error) return setMsg({ ok: false, text: errorMessage(error) });
      setCurrent("");
      setNext("");
      setConfirm("");
      setMsg({ ok: true, text: "비밀번호를 바꿨어요." });
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-[18px]">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="pw-cur" className="text-[13px] font-bold">현재 비밀번호</label>
        <input id="pw-cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={field} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="pw-new" className="text-[13px] font-bold">새 비밀번호</label>
        <input id="pw-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={field} />
        <span className="text-xs text-gray-off">{PASSWORD_MIN}자 이상</span>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="pw-cf" className="text-[13px] font-bold">새 비밀번호 확인</label>
        <input id="pw-cf" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={field} />
      </div>
      {msg && (
        <p
          role={msg.ok ? "status" : "alert"}
          className={`px-4 py-3.5 text-sm font-bold leading-[1.45] ${msg.ok ? "border bg-sel text-sel-ink" : "border-2"}`}
        >
          {msg.ok ? "완료 · " : "오류 · "}
          {msg.text}
        </p>
      )}
      <button disabled={busy} className="h-[52px] w-full bg-foreground text-base font-extrabold text-background disabled:opacity-50">
        {busy ? "바꾸는 중..." : "변경하기"}
      </button>
    </form>
  );
}

// 아이디·비밀번호 계정에서만 쓴다. 구글 계정은 설정 화면으로 돌려보낸다.
export default function PasswordChange() {
  const { user, profile } = useAuth();
  return (
    <RequireLogin>
      {user?.app_metadata?.provider === "google" || !profile?.username ? (
        <p className="text-sm">Google 계정은 비밀번호를 Google 계정 설정에서 바꿔요.</p>
      ) : (
        <Form username={profile.username} />
      )}
    </RequireLogin>
  );
}
