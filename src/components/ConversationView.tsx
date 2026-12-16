"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { duoIdsAmong, inviteDuo } from "@/lib/duo";
import { errorMessage } from "@/lib/errors";
import { clockLabel, dayLabel, listConversation, markRead, onNewPhoto, type PhotoMessage } from "@/lib/exchange";
import { getFriendship, getPerson, type Person } from "@/lib/social";
import { displayName } from "./Avatar";
import ExchangeHeader from "./ExchangeHeader";
import { DuoIcon, ReplyPhotoIcon } from "./icons";
import RequireLogin from "./RequireLogin";

type Data = { friend: Person; messages: PhotoMessage[]; duos: Set<string>; now: number };

function Inner({ friendId }: { friendId: string }) {
  const { user } = useAuth();
  const me = user!.id;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const router = useRouter();
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const marked = useRef(new Set<string>());
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => onNewPhoto(() => setVersion((v) => v + 1)), []);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [friend, link] = await Promise.all([getPerson(friendId), getFriendship(me, friendId)]);
        if (!friend || link?.status !== "accepted") throw new Error("친구끼리만 사진을 주고받을 수 있어요.");
        const messages = await listConversation(me, friendId);
        const duos = await duoIdsAmong(messages.map((m) => m.id));
        if (!cancelled) {
          setData({ friend, messages, duos, now: Date.now() });
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [me, friendId, version]);

  // 처음 열었을 때와 새 사진이 붙었을 때 가장 아래(최근)로 내려간다.
  const count = data?.messages.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [count]);

  // 받은 사진이 화면에 불러와지면 읽음으로 바꾼다. 실패하면 다음에 다시 시도한다.
  function onPhotoLoad(m: PhotoMessage) {
    if (m.recipient !== me || m.readAt || marked.current.has(m.id)) return;
    marked.current.add(m.id);
    markRead(me, [m.id]).catch(() => marked.current.delete(m.id));
  }

  if (error) {
    return (
      <>
        <ExchangeHeader title="주고받기" backHref="/exchange" backLabel="목록으로" />
        <p role="alert" className="px-4 py-6 text-sm text-red-600">
          {error}
        </p>
      </>
    );
  }
  if (!data) {
    return (
      <>
        <ExchangeHeader title="" backHref="/exchange" backLabel="목록으로" />
        <p className="px-4 py-6 text-sm text-zinc-500">불러오는 중...</p>
      </>
    );
  }

  async function invite() {
    if (inviting) return;
    setInviting(true);
    setInviteError(null);
    try {
      router.push(`/duo/${await inviteDuo(friendId)}`);
    } catch (e) {
      setInviteError(errorMessage(e));
    } finally {
      setInviting(false);
    }
  }

  const lastReceived = [...data.messages].reverse().find((m) => m.recipient === me);
  return (
    <>
      <ExchangeHeader title={displayName(data.friend)} backHref="/exchange" backLabel="목록으로" />
      <div className="flex flex-1 flex-col gap-4 px-4 pb-4">
        {data.messages.length === 0 && (
          <p className="py-10 text-center text-sm" style={{ color: "var(--gray-text)" }}>
            아직 주고받은 사진이 없어요.
          </p>
        )}
        <ol className="flex flex-col gap-4">
          {data.messages.map((m, i) => {
            const mine = m.sender === me;
            const day = dayLabel(m.createdAt, data.now);
            const newDay = i === 0 || dayLabel(data.messages[i - 1].createdAt, data.now) !== day;
            return (
              <li key={m.id} data-message={m.id} data-side={mine ? "right" : "left"} className="flex flex-col">
                {newDay && (
                  <div className="mb-4 flex items-center gap-3 text-xs" style={{ color: "var(--gray-text)" }}>
                    <span className="h-px flex-1" style={{ background: "var(--gray-line)" }} />
                    {day}
                    <span className="h-px flex-1" style={{ background: "var(--gray-line)" }} />
                  </div>
                )}
                <figure className={`flex w-[78%] flex-col gap-1 ${mine ? "self-end" : "self-start"}`}>
                  {/* 합성된 한 장 그대로, 원래 비율로 보여 준다(듀얼샷은 3:4, 같이 찍은 사진은 좌우로 긴 3:2). */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={m.imageUrl}
                    alt={mine ? "보낸 사진" : "받은 사진"}
                    loading={!mine && !m.readAt ? "eager" : "lazy"}
                    onLoad={() => onPhotoLoad(m)}
                    style={{ aspectRatio: "auto 3 / 4" }}
                    className="block h-auto w-full rounded-[16px] bg-soft"
                  />
                  <figcaption className="flex justify-between px-1 text-xs" style={{ color: "var(--gray-text)" }}>
                    <span>
                      {mine ? "보낸 사진" : "받은 사진"}
                      {m.replyTo ? " · 답장" : ""}
                      {data.duos.has(m.id) ? " · 같이 찍음" : ""}
                    </span>
                    <span>{clockLabel(m.createdAt)}</span>
                  </figcaption>
                </figure>
              </li>
            );
          })}
        </ol>
        <div ref={end} />
      </div>
      <div className="sticky bottom-0 bg-background px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
        {inviteError && (
          <p role="alert" className="mb-2 text-center text-sm text-red-500">
            {inviteError}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Link
            href={`/shoot?to=${friendId}${lastReceived ? `&reply=${lastReceived.id}` : ""}`}
            className="flex h-12 items-center justify-center gap-2 rounded-full border text-sm font-bold"
          >
            <ReplyPhotoIcon className="h-6 w-6" />
            {lastReceived ? "사진으로 답장" : "사진 보내기"}
          </Link>
          <button type="button" onClick={invite} disabled={inviting} className="flex h-12 items-center justify-center gap-2 rounded-full border text-sm font-bold disabled:opacity-50">
            <DuoIcon className="h-6 w-6" />
            같이 찍기
          </button>
        </div>
      </div>
    </>
  );
}

export default function ConversationView() {
  const { id } = useParams<{ id: string }>();
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
      <RequireLogin>
        <Inner key={id} friendId={id} />
      </RequireLogin>
    </div>
  );
}
