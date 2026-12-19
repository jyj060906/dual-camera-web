"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { listCommentsOnMine, type CommentNotice } from "@/lib/reactions";
import { getPerson, listFriendRequests, type Person } from "@/lib/social";
import Avatar, { displayName } from "./Avatar";
import RequireLogin from "./RequireLogin";

type Item = CommentNotice & { person: Person | null };

const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

// 알림: 받은 친구 요청과 내 게시물에 달린 댓글을 모아 보여 준다.
function Inner() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [incoming, setIncoming] = useState<Person[] | null>(null);
  const [comments, setComments] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const [reqs, list] = await Promise.all([listFriendRequests(userId), listCommentsOnMine(userId)]);
        const ids = [...new Set(list.map((c) => c.userId))];
        const people = new Map((await Promise.all(ids.map(async (id) => [id, await getPerson(id)] as const))));
        if (cancelled) return;
        setIncoming(reqs.incoming);
        setComments(list.map((c) => ({ ...c, person: people.get(c.userId) ?? null })));
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (error) return <p className="px-4 text-sm text-red-600">{error}</p>;
  if (!incoming || !comments) return <p className="px-4 text-sm text-zinc-500">불러오는 중...</p>;
  if (incoming.length === 0 && comments.length === 0) return <p className="px-4 py-16 text-center text-sm">새 알림이 없어요.</p>;

  return (
    <ul className="flex flex-col gap-2 px-4">
      {incoming.map((p) => (
        <li key={`req-${p.id}`}>
          <Link href="/friends" className="flex items-center gap-3 rounded-2xl bg-soft px-4 py-3 text-sm">
            <Avatar person={p} size={40} />
            <span className="min-w-0 flex-1">
              <b>{displayName(p)}</b>님이 친구 요청을 보냈어요
            </span>
            <span className="rounded-full bg-mint px-3 py-1 text-xs font-bold text-black">보기</span>
          </Link>
        </li>
      ))}
      {comments.map((c) => (
        <li key={c.id}>
          <Link href="/me" className="flex items-center gap-3 rounded-2xl bg-soft px-4 py-3 text-sm">
            {c.person && <Avatar person={c.person} size={40} />}
            <span className="min-w-0 flex-1">
              <b>{c.person ? displayName(c.person) : "누군가"}</b>님이 댓글을 남겼어요
              <span className="block truncate" style={{ color: "var(--gray-text)" }}>
                {c.content}
              </span>
            </span>
            <span className="flex-none text-xs" style={{ color: "var(--gray-text)" }}>
              {when(c.createdAt)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function NotificationsView() {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col pb-4">
      <header className="flex h-[72px] flex-none items-center px-4">
        <h1 className="text-xl font-extrabold" style={{ fontFamily: "var(--font-noto-sans-kr), sans-serif" }}>
          알림
        </h1>
      </header>
      <RequireLogin>
        <Inner />
      </RequireLogin>
    </div>
  );
}
