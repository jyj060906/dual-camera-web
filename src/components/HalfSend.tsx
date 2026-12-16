"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { sendHalf } from "@/lib/half";
import { getFriendship, getPerson, type Person } from "@/lib/social";
import { displayName } from "./Avatar";
import HalfCapture from "./HalfCapture";
import PageShell from "./PageShell";

// 고른 친구에게 보낼 첫 반쪽(왼쪽 컷)을 찍는다.
export default function HalfSend() {
  const { friend } = useParams<{ friend: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const me = user?.id ?? null;
  const [person, setPerson] = useState<Person | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0); // 보낼 때마다 올려서 다음에는 새로 찍게 한다

  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    (async () => {
      try {
        const [p, link] = await Promise.all([getPerson(friend), getFriendship(me, friend)]);
        if (cancelled) return;
        if (p && link?.status === "accepted") setPerson(p);
        else setError("친구끼리만 주고받을 수 있어요.");
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [friend, me]);

  if (!me || !person) {
    return (
      <PageShell title="주고받기" backHref={`/exchange/chat/${friend}`} backLabel="대화">
        <p role={error ? "alert" : "status"} className="text-sm">
          {error ?? "불러오는 중..."}
        </p>
      </PageShell>
    );
  }
  return (
    <HalfCapture
      key={`${friend}-${round}`}
      side="left"
      friendName={displayName(person)}
      draftKey={`half-draft:${me}:to:${friend}`}
      submitLabel="반쪽 보내기"
      onCancel={() => router.push(`/exchange/chat/${friend}`)}
      onSubmit={async (d) => {
        await sendHalf({ sid: d.shotId, photoId: d.photoId, me, friend, image: d.image, layout: d.layout });
        setRound((n) => n + 1);
        router.replace(`/exchange/${d.shotId}`);
      }}
    />
  );
}
