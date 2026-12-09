"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { listPostsBy, type Post } from "@/lib/posts";
import { displayName } from "./Avatar";
import MemoryCalendar from "./MemoryCalendar";
import PostViewer from "./PostViewer";
import RequireLogin from "./RequireLogin";

// 내 피드: feed-app 시안의 흑백 미니멀. 듀얼샷이 촘촘히 붙고 그리드/번호/스트립으로 볼 수 있다.
const INK = "var(--foreground)";
const GRAY = "var(--gray-text)";

type ViewMode = "calendar" | "grid";
const VIEW_MODES: { id: ViewMode; label: string }[] = [
  { id: "grid", label: "게시물" },
  { id: "calendar", label: "달력" },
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
        <div className="flex h-14 items-center justify-end px-2">
          <Link href="/settings" aria-label="설정" title="설정" className="flex h-11 w-11 items-center justify-center">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
              </svg>
          </Link>
        </div>
        <div className="flex items-center justify-between gap-3 px-4 pb-6 pt-1.5">
          <div className="min-w-0">
            <h1 className="truncate text-[28px] font-extrabold leading-[1.15] tracking-[-0.01em]">
              {displayName(profile ?? { nickname: "", username: null })}
            </h1>
            <p className="mt-[5px] truncate text-sm" style={{ color: GRAY }}>
              {profile?.username ? `@${profile.username}` : ""}
            </p>
            {profile?.bio && <p className="mt-1 text-[13px]" style={{ color: GRAY }}>{profile.bio.replace(/\s+/g, " ")}</p>}
          </div>
          <Link href="/profile" className="flex h-11 flex-none items-center bg-foreground px-[18px] text-sm font-bold text-background">
            프로필 수정
          </Link>
        </div>
      </header>

      {posts.length > 0 && (
        <div role="tablist" aria-label="보기 방식" className="flex h-12 border-y">
          {VIEW_MODES.map((m) => (
            <button
              key={m.id}
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`flex flex-1 items-center justify-center text-sm ${
                mode === m.id ? "bg-sel font-extrabold text-sel-ink shadow-[inset_0_-3px_0_var(--foreground)]" : "font-medium text-gray-off"
              }`}
            >
              {m.label}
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
        /* 게시물 그리드(시안 그대로). 번호는 내림차순: 맨 앞(가장 최근) 게시물이 가장 큰 번호이다. 3열, 열 사이 간격 0으로 가로 끝까지 붙는 4:3 썸네일, 행 간격 28px, 아래 가운데에 (1), (2)… */
        <ul className="grid grid-cols-3 gap-x-0 gap-y-7 pb-7 pt-[30px]">
          {list.map((p, i) => (
            <li key={p.id}>
              <button onClick={() => setOpen(p)} className="block w-full text-center" aria-label={`게시물 ${list.length - i} 열기`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.imageUrl} alt={p.caption || "듀얼샷"} className="block aspect-[4/3] w-full bg-soft object-cover" />
                <span className="mt-[7px] block text-[11px] font-medium leading-none">({list.length - i})</span>
              </button>
            </li>
          ))}
        </ul>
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
