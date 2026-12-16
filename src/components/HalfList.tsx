"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { STATE_LABEL, leftTime, listShots, onHalfChange, serverOffset, stateOf, type HalfShot } from "@/lib/half";
import { listFriends, type Person } from "@/lib/social";
import Avatar, { displayName } from "./Avatar";
import { ALERT_RED } from "./HomeView";
import PageShell from "./PageShell";
import RequireLogin from "./RequireLogin";

type Data = { friends: Person[]; shots: HalfShot[]; offset: number; now: number };

function Inner() {
  const { user } = useAuth();
  const me = user?.id ?? null;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    const load = async () => {
      try {
        const [friends, shots, offset] = await Promise.all([listFriends(me), listShots(), serverOffset()]);
        if (cancelled) return;
        setData({ friends, shots, offset, now: Date.now() + offset });
        setError(null);
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    };
    void load();
    const timer = setInterval(load, 30_000);
    const off = onHalfChange(load);
    return () => {
      cancelled = true;
      clearInterval(timer);
      off();
    };
  }, [me]);

  if (error && !data) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!data || !me) return <p className="text-sm text-zinc-500">불러오는 중...</p>;

  const person = new Map(data.friends.map((f) => [f.id, f]));
  return (
    <>
      <button type="button" onClick={() => setChoosing((v) => !v)} aria-expanded={choosing} className="h-12 rounded-full bg-foreground text-sm font-bold text-background">
        친구 선택
      </button>
      {choosing &&
        (data.friends.length === 0 ? (
          <p className="text-sm">
            아직 친구가 없어요.{" "}
            <Link href="/friends" className="underline">
              친구 찾기
            </Link>
          </p>
        ) : (
          <ul aria-label="보낼 친구" className="rounded-[12px] border">
            {data.friends.map((f) => (
              <li key={f.id}>
                <Link href={`/exchange/to/${f.id}`} className="flex min-h-14 items-center gap-3 px-3">
                  <Avatar person={f} size={36} />
                  <span className="truncate text-sm font-bold">{displayName(f)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ))}

      {data.shots.length === 0 ? (
        <p className="py-8 text-center text-sm" style={{ color: "var(--gray-text)" }}>
          친구를 골라 내 반쪽 사진을 먼저 보내 보세요.
        </p>
      ) : (
        <ul aria-label="주고받은 사진">
          {data.shots.map((s) => {
            const other = person.get(s.sender === me ? s.recipient : s.sender);
            if (!other) return null;
            const state = stateOf(s, me, data.now);
            return (
              <li key={s.id}>
                <Link href={`/exchange/${s.id}`} data-state={state} className="flex min-h-16 items-center gap-3">
                  <Avatar person={other} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{displayName(other)}</span>
                    <span className="block text-xs" style={{ color: "var(--gray-text)" }}>
                      {STATE_LABEL[state]}
                      {(state === "new" || state === "reply" || state === "sent") && ` · ${leftTime(s.expires_at, data.now)}`}
                    </span>
                  </span>
                  {state === "new" && <span aria-hidden data-dot="half" className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: ALERT_RED }} />}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export default function HalfList() {
  return (
    <PageShell title="주고받기" backHref="/" backLabel="홈">
      <RequireLogin>
        <Inner />
      </RequireLogin>
    </PageShell>
  );
}
