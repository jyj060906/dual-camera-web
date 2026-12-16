"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { listPostsBy, type Post } from "@/lib/posts";
import { displayName } from "./Avatar";
import { CalendarIcon, GridIcon } from "./icons";
import { LogoMark } from "./Logo";
import MemoryCalendar from "./MemoryCalendar";
import PhotoGrid from "./PhotoGrid";
import PostViewer from "./PostViewer";
import RequireLogin from "./RequireLogin";

// 내 피드: feed-app 시안의 흑백 미니멀. 듀얼샷이 촘촘히 붙고 그리드/번호/스트립으로 볼 수 있다.
const INK = "var(--foreground)";
const GRAY = "var(--gray-text)";

type ViewMode = "calendar" | "grid";
const VIEW_MODES: { id: ViewMode; label: string; Icon: (p: { className?: string }) => React.ReactNode }[] = [
  { id: "grid", label: "사진", Icon: GridIcon },
  { id: "calendar", label: "달력", Icon: CalendarIcon },
];

function Inner() {
  const { profile, user } = useAuth();
  const userId = user?.id ?? null;
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState<Post | null>(null);
  const [mode, setMode] = useState<ViewMode>("grid");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!userId) return;
        const list = await listPostsBy(userId);
        if (!cancelled) setPosts(list);
      } catch (e) {
        if (!cancelled) setLoadError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const closeViewer = useCallback(() => setOpen(null), []);

  if (loadError) return <p className="p-4 text-sm text-red-600">{loadError}</p>;
  if (!posts) return <p className="p-4 text-sm" style={{ color: INK }}>불러오는 중...</p>;

  const list = posts;

  return (
    <div className="flex min-h-screen flex-col" style={{ background: "var(--background)", color: INK }}>
      <div className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col">
      <header>
        {/* 왼쪽 18px: 닉네임 글자에는 자체 여백이 약 2px 있어서 로고를 그만큼 들여 보이는 끝을 맞춘다. */}
        <div className="flex h-14 items-center justify-between pl-[18px] pr-2">
          <LogoMark width={60} />
          <Link href="/settings" aria-label="설정" title="설정" className="flex h-11 w-11 items-center justify-center">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
              </svg>
          </Link>
        </div>
        {/* 로고 글자 아래에서 닉네임 글자 위까지 약 17px */}
        <div className="flex items-center justify-between gap-3 px-4 pb-6 pt-1">
          <div className="min-w-0">
            <h1 className="truncate text-[28px] font-extrabold leading-[1.15] tracking-[-0.01em]">
              {displayName(profile ?? { nickname: "", username: null })}
            </h1>
            <p className="mt-[5px] truncate text-sm" style={{ color: GRAY }}>
              {profile?.username ? `@${profile.username}` : ""}
            </p>
            {profile?.bio && <p className="mt-1 text-[13px]" style={{ color: GRAY }}>{profile.bio.replace(/\s+/g, " ")}</p>}
          </div>
          <Link href="/profile" className="flex h-11 flex-none items-center rounded-full border border-foreground bg-background px-5 text-sm font-bold text-foreground">
            프로필 수정
          </Link>
        </div>
      </header>

      {posts.length > 0 && (
        <div role="tablist" aria-label="보기 방식" className="flex gap-2 px-4 pb-1">
          {VIEW_MODES.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              onClick={() => setMode(id)}
              className={`flex h-11 items-center gap-2 rounded-full px-5 text-[15px] ${mode === id ? "bg-foreground font-extrabold text-background" : "font-medium text-foreground"}`}
            >
              <Icon className="h-6 w-6" />
              {label}
            </button>
          ))}
        </div>
      )}

      {posts.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-sm">
          <p>아직 올린 사진이 없어요.</p>
          <Link href="/shoot" className="border px-4 py-2" style={{ borderColor: INK }}>
            듀얼샷 만들러 가기
          </Link>
        </div>
      ) : mode === "calendar" ? (
        <MemoryCalendar posts={posts} onOpen={setOpen} />
      ) : (
        <PhotoGrid posts={list} onOpen={setOpen} />
      )}

      </div>

      {open && (
        <PostViewer
          posts={posts}
          onDeleted={(id) => setPosts((cur) => cur && cur.filter((x) => x.id !== id))}
          startId={open.id}
          handle={profile?.username ? `@${profile.username}` : displayName(profile ?? { nickname: "", username: null })}
          onClose={closeViewer}
        />
      )}
    </div>
  );
}

export default function FeedView() {
  return (
    <RequireLogin>
      <Inner />
    </RequireLogin>
  );
}
