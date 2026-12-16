"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { listHomeFeed, type Post } from "@/lib/posts";
import { isSplashActive, markScreenReady } from "@/lib/splash";
import PostViewer from "./PostViewer";
import RequireLogin from "./RequireLogin";

// 홈의 feed: 내 글, 친구들의 글, 전체 공개 글을 최신순으로 보여 준다(하트·댓글 포함).
function Inner() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const list = await listHomeFeed();
        // 시작 화면이 떠 있으면 첫 사진까지 받은 뒤에 걷는다(실패해도 끝난 것으로 본다).
        if (isSplashActive() && list[0]) {
          await new Promise<void>((resolve) => {
            const img = new Image();
            img.onload = img.onerror = () => resolve();
            img.src = list[0].imageUrl;
          });
        }
        if (!cancelled) setPosts(list);
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const shown = posts !== null || error !== null;
  useEffect(() => {
    if (shown) markScreenReady();
  }, [shown]);

  if (error) return <p className="px-4 text-sm text-red-600">{error}</p>;
  if (!posts) return <p className="px-4 text-sm text-zinc-500">불러오는 중...</p>;
  if (posts.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-16 text-center text-sm">
        <p>아직 볼 사진이 없어요.</p>
        <p style={{ color: "var(--gray-text)" }}>친구를 추가하면 친구의 사진도 여기에 보여요</p>
        <div className="flex gap-2">
          <Link href="/friends" className="border px-4 py-2">
            친구 찾기
          </Link>
          <Link href="/shoot" className="bg-foreground px-4 py-2 text-background">
            찍으러 가기
          </Link>
        </div>
      </div>
    );
  }
  const hasFriendPosts = posts.some((p) => p.author && p.author.id !== userId);
  return (
    <>
      {!hasFriendPosts && (
        <p className="px-4 pb-3 text-sm" style={{ color: "var(--gray-text)" }}>
          친구를 추가하면 친구의 사진도 여기에 보여요{" "}
          <Link href="/friends" className="underline">
            친구 찾기
          </Link>
        </p>
      )}
      <PostViewer posts={posts} inline onDeleted={(id) => setPosts((cur) => cur && cur.filter((x) => x.id !== id))} />
    </>
  );
}

export default function FriendFeed() {
  return (
    <div className="flex flex-1 flex-col pt-1">
      <RequireLogin>
        <Inner />
      </RequireLogin>
    </div>
  );
}
