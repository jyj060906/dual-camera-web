"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { getMessage } from "@/lib/exchange";
import { getFriendship, getPerson, type Person } from "@/lib/social";
import DualShot from "./DualShot";

export type SendTarget = {
  friendId: string;
  replyTo: string | null;
  person: Person | null; // 확인되기 전·친구가 아니면 null
  replyImageUrl: string | null;
  error: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Loaded = { key: string; person: Person | null; replyImageUrl: string | null; error: string | null };

// 촬영 화면. 주소에 to(받는 친구)와 reply(답장 대상 사진)가 있으면 보내기용으로 연다. 없으면 예전과 같다.
// 정보를 주소에 두어서 촬영·편집 중에 새로고침해도 받는 사람이 유지된다.
export default function ShootRoute() {
  const params = useSearchParams();
  const { user } = useAuth();
  const me = user?.id ?? null;
  const rawTo = params.get("to");
  const rawReply = params.get("reply");
  const to = rawTo && UUID.test(rawTo) ? rawTo : null;
  const reply = to && rawReply && UUID.test(rawReply) ? rawReply : null;
  const key = `${to ?? ""}:${reply ?? ""}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!to || !me) return;
    let cancelled = false;
    (async () => {
      try {
        const [person, link, target] = await Promise.all([getPerson(to), getFriendship(me, to), reply ? getMessage(reply) : null]);
        if (cancelled) return;
        const friend = person && link?.status === "accepted" ? person : null;
        setLoaded({ key, person: friend, replyImageUrl: target?.imageUrl ?? null, error: friend ? null : "친구끼리만 사진을 보낼 수 있어요." });
      } catch (e) {
        if (!cancelled) setLoaded({ key, person: null, replyImageUrl: null, error: errorMessage(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [to, reply, me, key]);

  const info = loaded?.key === key ? loaded : null;
  const target: SendTarget | undefined = to
    ? { friendId: to, replyTo: reply, person: info?.person ?? null, replyImageUrl: info?.replyImageUrl ?? null, error: info?.error ?? null }
    : undefined;
  // 받는 사람·답장 대상이 바뀌면 촬영 화면을 새로 시작한다(이전 사진이 다른 사람에게 가지 않게).
  return <DualShot key={key} target={target} />;
}
