"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { agoLabel, listMyMessages, onNewPhoto, type PhotoMessage } from "@/lib/exchange";
import { listShots, onHalfChange, previewUrls, serverOffset, stateOf, type HalfShot } from "@/lib/half";
import { listFriends, type Person } from "@/lib/social";
import Avatar, { displayName } from "./Avatar";
import { ALERT_RED } from "./HomeView";
import { ChevronRightIcon } from "./icons";
import PageShell from "./PageShell";
import RequireLogin from "./RequireLogin";

type Row = { friend: Person; at: string | null; thumb: string | null; text: string; unread: boolean };
type Data = { rows: Row[]; now: number; notice: string | null };

function Inner() {
  const { user } = useAuth();
  const me = user?.id ?? null;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    const load = async () => {
      try {
        const friends = await listFriends(me);
        // 사진 메시지와 반쪽 사진은 서버 설정이 따로라서, 한쪽이 안 돼도 다른 쪽은 보여 준다.
        let notice: string | null = null;
        const soft = <T,>(p: Promise<T>, fallback: T) =>
          p.catch((e) => {
            notice = errorMessage(e);
            return fallback;
          });
        const [messages, shots, offset] = await Promise.all([
          soft<PhotoMessage[]>(listMyMessages(), []),
          soft<HalfShot[]>(listShots(), []),
          soft(serverOffset(), 0),
        ]);
        const now = Date.now() + offset;
        const latestShots = friends.flatMap((f) => shots.find((s) => s.sender === f.id || s.recipient === f.id) ?? []);
        const urls = await soft(previewUrls(latestShots), new Map<string, string>());
        const rows: Row[] = friends.map((friend) => {
          const mine = messages.filter((m) => m.sender === friend.id || m.recipient === friend.id);
          const theirs = shots.filter((s) => s.sender === friend.id || s.recipient === friend.id);
          const message = mine[0];
          const shot = theirs[0];
          const shotAt = shot ? (shot.completed_at ?? shot.created_at) : null;
          const useShot = shotAt !== null && (!message || shotAt > message.createdAt);
          const unread = mine.some((m) => m.recipient === me && !m.readAt) || theirs.some((s) => stateOf(s, me, now) === "new");
          let text = "아직 주고받은 사진이 없어요";
          if (useShot) text = stateOf(shot, me, now) === "done" ? "함께 만든 사진" : "반쪽 사진";
          else if (message) text = message.sender === me ? "보낸 사진" : "받은 사진";
          if (unread) text = "새 사진";
          return {
            friend,
            at: useShot ? shotAt : (message?.createdAt ?? null),
            thumb: useShot ? (urls.get(shot.id) ?? null) : (message?.imageUrl ?? null),
            text,
            unread,
          };
        });
        rows.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
        if (!cancelled) {
          setData({ rows, now, notice });
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    };
    void load();
    const timer = setInterval(load, 30_000);
    const offPhotos = onNewPhoto(load);
    const offHalves = onHalfChange(load);
    return () => {
      cancelled = true;
      clearInterval(timer);
      offPhotos();
      offHalves();
    };
  }, [me]);

  if (error && !data) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!data) return <p className="text-sm text-zinc-500">불러오는 중...</p>;
  if (data.rows.length === 0) {
    return (
      <p className="py-10 text-center text-sm">
        아직 친구가 없어요.{" "}
        <Link href="/friends" className="underline">
          친구 찾기
        </Link>
      </p>
    );
  }
  return (
    <>
      {data.notice && (
        <p role="alert" className="text-sm text-red-600">
          {data.notice}
        </p>
      )}
      <ul aria-label="친구">
        {data.rows.map((r) => (
          <li key={r.friend.id} className="border-b" style={{ borderColor: "var(--gray-line)" }}>
            <Link href={`/exchange/chat/${r.friend.id}`} data-friend={r.friend.id} className="flex min-h-20 items-center gap-3 py-2">
              {r.thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.thumb} alt="" data-thumb className="h-16 w-16 flex-none rounded-[12px] bg-soft object-cover" />
              ) : (
                <span className="flex h-16 w-16 flex-none items-center justify-center">
                  <Avatar person={r.friend} size={48} />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base font-extrabold">{displayName(r.friend)}</span>
                <span className="flex items-center gap-1.5 text-sm" style={{ color: "var(--gray-text)" }}>
                  {r.text}
                  {r.unread && <span aria-hidden data-dot="friend" className="h-2 w-2 rounded-full" style={{ background: ALERT_RED }} />}
                  {r.at && <span>· {agoLabel(r.at, data.now)}</span>}
                </span>
              </span>
              <ChevronRightIcon className="h-6 w-6 flex-none" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function ChatList() {
  return (
    <PageShell title="주고받기" backHref="/" backLabel="홈">
      <RequireLogin>
        <Inner />
      </RequireLogin>
    </PageShell>
  );
}
