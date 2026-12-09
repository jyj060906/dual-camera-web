"use client";

import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { PASSWORD_MIN, getSupabase, idToEmail } from "@/lib/supabase";
import { useTheme, type Theme } from "@/lib/theme";
import RequireLogin from "./RequireLogin";

const THEMES: { id: Theme; label: string }[] = [
  { id: "light", label: "라이트" },
  { id: "dark", label: "다크" },
];

function ThemeSection() {
  const { theme, choose } = useTheme();
  return (
    <section aria-labelledby="theme-h" className="flex flex-col gap-2">
      <h2 id="theme-h" className="text-sm font-medium">테마</h2>
      <div role="radiogroup" aria-label="테마" className="flex">
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={theme === t.id}
            onClick={() => choose(t.id)}
            className={`h-11 flex-1 border text-sm ${theme === t.id ? "bg-foreground font-medium text-background" : ""}`}
          >
            {t.label}
          </button>
        ))}
      </div>
    </section>
  );
}

function PasswordForm({ username }: { username: string }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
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

  const field = "h-11 w-full border bg-background px-3 text-[16px]";
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="h-11 border text-sm">
        비밀번호 변경
      </button>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">비밀번호 변경</h3>
      <label className="flex flex-col gap-1 text-xs">
        현재 비밀번호
        <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={field} />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        새 비밀번호
        <input type="password" autoComplete="new-password" placeholder={`${PASSWORD_MIN}자 이상`} value={next} onChange={(e) => setNext(e.target.value)} className={field} />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        새 비밀번호 확인
        <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={field} />
      </label>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "" : "text-red-500"}`}>
          {msg.text}
        </p>
      )}
      <div className="flex gap-2">
        <button disabled={busy || !current || !next || !confirm} className="h-11 flex-1 bg-foreground text-sm font-medium text-background disabled:opacity-50">
          {busy ? "바꾸는 중..." : "바꾸기"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="h-11 flex-1 border text-sm">
          닫기
        </button>
      </div>
    </form>
  );
}

// 내 계정: 로그인한 본인에게만 보인다(RequireLogin). 로그인 방법에 따라 보여 주는 것이 다르다.
function AccountSection() {
  const { user, profile } = useAuth();
  if (!user) return null;
  const google = user.app_metadata?.provider === "google";
  return (
    <section aria-labelledby="acct-h" className="flex flex-col gap-3">
      <h2 id="acct-h" className="text-sm font-medium">내 계정</h2>
      <dl className="flex flex-col gap-2 text-sm">
        <div className="flex justify-between gap-4 border-b py-2">
          <dt className="text-gray-off">{google ? "이메일" : "아이디"}</dt>
          <dd className="min-w-0 truncate">{google ? user.email ?? "-" : profile?.username ? `@${profile.username}` : "-"}</dd>
        </div>
        <div className="flex justify-between gap-4 border-b py-2">
          <dt className="text-gray-off">로그인 방법</dt>
          <dd>{google ? "Google" : "아이디·비밀번호"}</dd>
        </div>
      </dl>
      {google ? (
        <p className="text-xs text-gray-off">Google 계정으로 로그인했어요. 비밀번호는 Google에서 관리해요.</p>
      ) : profile?.username ? (
        <PasswordForm username={profile.username} />
      ) : null}
    </section>
  );
}

export default function SettingsView() {
  return (
    <div className="flex flex-col gap-8">
      <RequireLogin>
        <AccountSection />
      </RequireLogin>
      <ThemeSection />
    </div>
  );
}
