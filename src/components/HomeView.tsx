"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { listPostsBy, type Post } from "@/lib/posts";
import { isSplashActive, markScreenReady } from "@/lib/splash";
import { displayName } from "./Avatar";
import { ChevronRightIcon, FramesIcon, ReplyPhotoIcon, UsersIcon } from "./icons";
import Logo from "./Logo";
import PostViewer from "./PostViewer";
import { useRequestCount } from "./useRequestCount";
import { useUnreadPhotos } from "./useUnreadPhotos";

export const ALERT_RED = "#E65045"; // 새 사진 알림 점과 눌린 하트에만 쓴다.
const COVER = "/home-cover.jpg";

// 사진 하나를 미리 받는다(실패해도 끝난 것으로 본다. 사진 때문에 시작 화면이 영영 남지 않게).
const preload = (src: string) =>
  new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
  });

// 홈: 로고·친구, 촬영 커버, 친구 사진·주고받기, 내 최근 사진 3장.
export default function HomeView() {
  const { user, profile } = useAuth();
  const userId = user?.id ?? null;
  const requests = useRequestCount(userId);
  const unread = useUnreadPhotos(userId);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Post | null>(null);
  const closeViewer = useCallback(() => setOpen(null), []);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const list = await listPostsBy(userId);
        list.sort((a, b) => b.created_at.localeCompare(a.created_at)); // 최근 것부터
        if (isSplashActive()) await Promise.all([COVER, ...list.slice(0, 3).map((p) => p.imageUrl)].map(preload));
        if (!cancelled) setPosts(list);
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // 첫 화면을 쓸 수 있게 되면 시작 화면을 걷는다.
  const shown = posts !== null || error !== null;
  useEffect(() => {
    if (shown) markScreenReady();
  }, [shown]);

  const friendsLabel = unread > 0 ? `친구, 새 사진 ${unread}장` : requests > 0 ? `친구, 새 요청 ${requests}개` : "친구";

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 pb-4">
      <header className="flex h-[72px] flex-none items-center justify-between">
        <h1 className="-ml-1">
          <Logo />
        </h1>
        <Link href="/friends" aria-label={friendsLabel} title="친구" className="relative -mr-2 flex h-11 w-11 items-center justify-center">
          <UsersIcon className="h-7 w-7" />
          {/* 빨간 점은 읽지 않은 새 사진. 친구 요청만 있으면 글자색 점이다. */}
          {(unread > 0 || requests > 0) && (
            <span
              aria-hidden
              data-dot={unread > 0 ? "photo" : "request"}
              className="absolute right-1 top-1.5 h-2.5 w-2.5 rounded-full"
              style={{ background: unread > 0 ? ALERT_RED : "var(--foreground)" }}
            />
          )}
        </Link>
      </header>

      <section aria-label="촬영" className="relative aspect-[10/9] w-full flex-none overflow-hidden rounded-[16px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={COVER} alt="" className="h-full w-full object-cover" />
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/55 to-transparent" />
        <Link href="/shoot" className="absolute bottom-3 left-1/2 flex min-w-11 -translate-x-1/2 flex-col items-center gap-2 text-sm font-bold text-white">
          <span aria-hidden className="flex h-[68px] w-[68px] items-center justify-center rounded-full border-2 border-white">
            <span className="h-[56px] w-[56px] rounded-full bg-white" />
          </span>
          촬영 열기
        </Link>
      </section>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <Link href="/friends/photos" className="flex h-11 items-center justify-center gap-2 rounded-full border text-sm font-bold">
          <FramesIcon className="h-6 w-6" />
          친구 사진
        </Link>
        <Link href="/exchange" className="flex h-11 items-center justify-center gap-2 rounded-full border text-sm font-bold">
          <ReplyPhotoIcon className="h-6 w-6" />
          주고받기
        </Link>
      </div>

      <section aria-label="내 최근 사진" className="mt-3">
        <Link href="/me" aria-label="내 feed 열기" className="flex h-12 items-center justify-between">
          <span className="text-xl font-extrabold" style={{ fontFamily: "var(--font-noto-sans-kr), sans-serif" }}>
            feed
          </span>
          <ChevronRightIcon className="h-6 w-6" />
        </Link>
        {error ? (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        ) : posts === null ? (
          <p className="text-sm" style={{ color: "var(--gray-text)" }}>
            불러오는 중...
          </p>
        ) : posts.length === 0 ? (
          <p className="text-sm" style={{ color: "var(--gray-text)" }}>
            아직 올린 사진이 없어요. 촬영해서 게시하면 여기에 보여요.
          </p>
        ) : (
          <ul className="grid grid-cols-3 gap-2.5">
            {posts.slice(0, 3).map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setOpen(p)} aria-label={p.caption ? `사진 열기: ${p.caption}` : "사진 열기"} className="block w-full">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.imageUrl} alt={p.caption || "듀얼샷"} className="block aspect-[3/4] w-full rounded-[12px] bg-soft object-contain" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {open && posts && (
        <PostViewer
          posts={posts}
          startId={open.id}
          handle={profile?.username ? `@${profile.username}` : displayName(profile ?? { nickname: "", username: null })}
          onClose={closeViewer}
          onDeleted={(id) => setPosts((cur) => cur && cur.filter((x) => x.id !== id))}
        />
      )}
    </div>
  );
}
