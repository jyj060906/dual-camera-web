"use client";

import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { useTheme, type Theme } from "@/lib/theme";
import RequireLogin from "./RequireLogin";

const THEMES: { id: Theme; label: string; hint: string }[] = [
  { id: "light", label: "라이트 모드", hint: "흰색 배경 · 검정 글자" },
  { id: "dark", label: "다크 모드", hint: "검정 배경 · 흰 글자" },
];

function ThemeSection() {
  const { theme, choose } = useTheme();
  return (
    <section aria-labelledby="theme-h" className="mt-10">
      <h2 id="theme-h" className="mb-1.5 text-xl font-extrabold">테마</h2>
      <p className="mb-4 text-[13px] opacity-80">선택하면 바로 모든 화면에 적용돼요.</p>
      <div role="radiogroup" aria-label="테마 선택" className="flex flex-col gap-2.5">
        {THEMES.map((t) => {
          const on = theme === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => choose(t.id)}
              className={`flex h-16 items-center gap-3.5 px-4 text-left ${on ? "border-2 bg-sel text-sel-ink" : "border"}`}
            >
              <span className="flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full border-2 border-current">
                {on && <span className="h-2.5 w-2.5 rounded-full bg-current" />}
              </span>
              <span className="flex flex-1 flex-col gap-0.5">
                <span className="text-base font-bold">{t.label}</span>
                <span className="text-xs opacity-80">{t.hint}</span>
              </span>
              {on && <span className="text-[13px] font-extrabold">선택됨</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

// 내 계정: 로그인한 본인에게만 보인다(RequireLogin). 로그인 방법에 따라 보여 주는 것이 다르다.
function AccountSection() {
  const { user, profile } = useAuth();
  if (!user) return null;
  const google = user.app_metadata?.provider === "google";
  const row = "flex min-h-[52px] items-center justify-between gap-3 border-b";
  return (
    <section aria-labelledby="acct-h">
      <h2 id="acct-h" className="mb-1 text-xl font-extrabold">내 계정</h2>
      <p className="mb-3.5 flex items-center gap-1.5 text-xs opacity-80">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="4" y="11" width="16" height="10" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
        이 정보는 나에게만 보여요.
      </p>
      <dl className="border-t">
        <div className={row}>
          <dt className="text-sm opacity-80">{google ? "이메일" : "아이디"}</dt>
          <dd className="break-all text-right text-[15px] font-bold">{google ? user.email ?? "-" : profile?.username ? `@${profile.username}` : "-"}</dd>
        </div>
        <div className={row}>
          <dt className="text-sm opacity-80">로그인 방법</dt>
          <dd className="text-right text-[15px] font-bold">{google ? "Google" : "아이디 + 비밀번호"}</dd>
        </div>
      </dl>
      {google ? (
        <p className="mt-3 text-[13px] leading-[1.55]">Google 계정이 로그인을 관리해요. 비밀번호는 Google 계정 설정에서 바꿀 수 있어요.</p>
      ) : (
        <Link href="/settings/password" className="mt-3 flex h-[52px] items-center justify-between border px-4 text-[15px] font-bold">
          비밀번호 변경
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </Link>
      )}
    </section>
  );
}

export default function SettingsView() {
  return (
    <>
      <RequireLogin>
        <AccountSection />
      </RequireLogin>
      <ThemeSection />
      <section className="mt-10">
        <h2 className="mb-1.5 text-xl font-extrabold">사진 점검 기록</h2>
        <p className="mb-4 text-[13px] opacity-80">에이전트가 사진마다 무엇을 보고 어떤 작업을 골랐는지, 수정 전 원본을 이 기기에서 볼 수 있어요.</p>
        <Link href="/settings/agent" className="flex h-[52px] items-center justify-between border px-4 text-[15px] font-bold">
          점검 기록 보기
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </Link>
      </section>
    </>
  );
}
