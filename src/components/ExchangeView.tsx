"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { agoLabel, listMyMessages, onNewPhoto, type PhotoMessage } from "@/lib/exchange";
import { listFriends, type Person } from "@/lib/social";
import Avatar, { displayName } from "./Avatar";
import ExchangeHeader from "./ExchangeHeader";
import { ALERT_RED } from "./HomeView";
import { ChevronRightIcon, ReplyPhotoIcon, UsersIcon } from "./icons";
import RequireLogin from "./RequireLogin";

type Thread = { friend: Person; latest: PhotoMessage; unread: PhotoMessage | null };

function Inner() {
  const { user } = useAuth();
  const me = user!.id;
  const [data, setData] = useState<{ friends: Person[]; threads: Thread[]; now: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => onNewPhoto(() => setVersion((v) => v + 1)), []);
  useEffect(() => {
    let cancelled = false;
    Promise.all([listFriends(me), listMyMessages()])
      .then(([friends, messages]) => {
        if (cancelled) return;
        const threads: Thread[] = [];
        for (const friend of friends) {
          const mine = messages.filter((m) => m.sender === friend.id || m.recipient === friend.id);
          if (mine.length === 0) continue;
          threads.push({ friend, latest: mine[0], unread: mine.find((m) => m.recipient === me && !m.readAt) ?? null });
        }
        threads.sort((a, b) => b.latest.createdAt.localeCompare(a.latest.createdAt));
        setData({ friends, threads, now: Date.now() });
        setError(null);
      })
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [me, version]);

  if (error) {
    return (
      <p role="alert" className="px-4 py-6 text-sm text-red-600">
        {error}
      </p>
    );
  }
  if (!data) return <p className="px-4 py-6 text-sm text-zinc-500">불러오는 중...</p>;

  const status = (t: Thread) => {
    if (t.unread) return "새 사진";
    if (t.latest.sender === me) return t.latest.replyTo ? "답장 보냄" : "사진 보냄";
    return "받은 사진";
  };

  return (
    <div className="flex flex-1 flex-col px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      {data.threads.length === 0 && (
        <p className="py-10 text-center text-sm" style={{ color: "var(--gray-text)" }}>
          아직 주고받은 사진이 없어요. 친구를 골라 먼저 보내 보세요.
        </p>
      )}
      <ul className="flex flex-col">
        {data.threads.map((t) => (
          <li key={t.friend.id} className="border-b py-4" style={{ borderColor: "var(--gray-line)" }}>
            <Link href={`/exchange/${t.friend.id}`} className="flex min-h-11 items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={t.latest.imageUrl} alt="" className="h-16 w-16 flex-none rounded-[12px] bg-soft object-cover" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base font-extrabold">{displayName(t.friend)}</span>
                <span className="flex items-center gap-1.5 text-sm" style={{ color: "var(--gray-text)" }}>
                  {status(t)}
                  {t.unread && <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: ALERT_RED }} />}
                  <span>{agoLabel(t.latest.createdAt, data.now)}</span>
                </span>
              </span>
              <ChevronRightIcon className="h-6 w-6 flex-none" />
            </Link>
            {t.unread && (
              <>
                <Link href={`/exchange/${t.friend.id}`} aria-label={`${displayName(t.friend)}의 새 사진 보기`} className="mt-3 block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={t.unread.imageUrl} alt={`${displayName(t.friend)}가 보낸 사진`} style={{ aspectRatio: "auto 3 / 4" }} className="mx-auto block h-auto w-3/4 rounded-[16px] bg-soft" />
                </Link>
                <Link href={`/shoot?to=${t.friend.id}&reply=${t.unread.id}`} className="mt-3 flex h-11 items-center justify-center gap-2 rounded-full border text-sm font-bold">
                  <ReplyPhotoIcon className="h-6 w-6" />
                  사진으로 답장
                </Link>
              </>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-auto pt-4">
        {picking && (
          <ul aria-label="친구 목록" className="mb-3 max-h-[40dvh] overflow-y-auto rounded-[16px] border">
            {data.friends.length === 0 && (
              <li className="p-4 text-center text-sm">
                아직 친구가 없어요.{" "}
                <Link href="/friends" className="underline">
                  친구 찾기
                </Link>
              </li>
            )}
            {data.friends.map((f) => (
              <li key={f.id}>
                <Link href={`/exchange/${f.id}`} className="flex min-h-14 items-center gap-3 px-4">
                  <Avatar person={f} size={36} />
                  <span className="truncate text-sm font-bold">{displayName(f)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <button type="button" aria-expanded={picking} onClick={() => setPicking((p) => !p)} className="flex h-11 w-full items-center justify-center gap-2 rounded-full border text-sm font-bold">
          <UsersIcon className="h-6 w-6" />
          친구 선택
        </button>
      </div>
    </div>
  );
}

export default function ExchangeView() {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
      <ExchangeHeader title="친구와 주고받기" backHref="/" backLabel="홈으로" />
      <RequireLogin>
        <Inner />
      </RequireLogin>
    </div>
  );
}
