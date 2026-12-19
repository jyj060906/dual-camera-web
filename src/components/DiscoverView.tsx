"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { listDiscoverFeed, type Post } from "@/lib/posts";
import { friendLinks } from "@/lib/social";
import { displayName } from "./Avatar";
import Logo from "./Logo";
import RequireLogin from "./RequireLogin";

// 발견: 친구가 아닌 사람들의 전체 공개 사진을 2열로 둘러본다. 사진을 누르면 그 사람의 프로필로 간다.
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
        const links = await friendLinks(userId);
        const friends = new Set([...links].filter(([, l]) => l.status === "accepted").map(([id]) => id));
        const list = await listDiscoverFeed(userId, friends);
        if (!cancelled) setPosts(list);
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (error) return <p className="px-4 text-sm text-red-600">{error}</p>;
  if (!posts) return <p className="px-4 text-sm text-zinc-500">불러오는 중...</p>;
  if (posts.length === 0) return <p className="px-4 py-16 text-center text-sm">아직 볼 공개 사진이 없어요.</p>;

  return (
    <ul className="grid grid-cols-2 gap-2 px-3.5">
      {posts.map((p) => {
        const name = p.author ? displayName(p.author) : "";
        const href = p.author?.username ? `/u/${p.author.username}` : "/discover";
        return (
          <li key={p.id}>
            <Link href={href} className="relative block aspect-[3/4] overflow-hidden rounded-xl bg-soft">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.imageUrl} alt={p.caption || `${name}의 사진`} className="h-full w-full object-cover" />
              {name && <span className="absolute bottom-2 left-2 rounded-full bg-black/45 px-2.5 py-1 text-xs text-white">{name}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function DiscoverView() {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col pb-4">
      <header className="flex h-[72px] flex-none items-center px-4">
        <h1 className="-ml-1">
          <Logo />
        </h1>
      </header>
      <RequireLogin>
        <Inner />
      </RequireLogin>
    </div>
  );
}
