"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { clockLabel, dayLabel, listConversation, markRead, onNewPhoto, type PhotoMessage } from "@/lib/exchange";
import { STATE_LABEL, layoutOf, leftTime, listShots, onHalfChange, previewUrls, serverOffset, stateOf, type HalfShot } from "@/lib/half";
import { getFriendship, getPerson, type Person } from "@/lib/social";
import { displayName } from "./Avatar";
import { ChevronLeftIcon, FramesIcon, ReplyPhotoIcon } from "./icons";
import PostScreen from "./PostScreen";
import RequireLogin from "./RequireLogin";

type Data = { friend: Person; messages: PhotoMessage[]; shots: HalfShot[]; urls: Map<string, string>; now: number; notice: string | null };
type Item = { at: string; key: string } & ({ message: PhotoMessage } | { shot: HalfShot });

// 받은 사진이 화면에 실제로 보이면(불러온 뒤 절반 이상) 한 번 알려 준다.
function Photo({ src, alt, watch, onSeen, onOpen }: { src: string; alt: string; watch: boolean; onSeen: () => void; onOpen: () => void }) {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  const seen = useRef(onSeen);
  useEffect(() => {
    seen.current = onSeen;
  });
  useEffect(() => {
    const img = ref.current;
    if (!watch || !loaded || !img) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && document.visibilityState === "visible") seen.current();
      },
      { threshold: 0.5 },
    );
    io.observe(img);
    return () => io.disconnect();
  }, [watch, loaded]);
  return (
    <button type="button" onClick={onOpen} aria-label={`${alt} 크게 보기`} className="block w-full">
      {/* 합성된 한 장 그대로, 원래 비율로 보여 준다(듀얼샷의 구도가 그대로다). */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={ref} src={src} alt={alt} onLoad={() => setLoaded(true)} style={{ aspectRatio: "auto 3 / 4" }} className="block h-auto w-full rounded-[16px] bg-soft" />
    </button>
  );
}

function Inner({ friendId }: { friendId: string }) {
  const { user } = useAuth();
  const me = user!.id;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [zoomed, setZoomed] = useState<PhotoMessage | null>(null);
  const [posting, setPosting] = useState<{ blob: Blob; takenAt: string } | null>(null);
  const marked = useRef(new Set<string>());

  useEffect(() => {
    const again = () => setVersion((v) => v + 1);
    const offPhotos = onNewPhoto(again);
    const offHalves = onHalfChange(again);
    const timer = setInterval(again, 20_000);
    return () => {
      offPhotos();
      offHalves();
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [friend, link] = await Promise.all([getPerson(friendId), getFriendship(me, friendId)]);
        if (!friend || link?.status !== "accepted") throw new Error("친구끼리만 사진을 주고받을 수 있어요.");
        let notice: string | null = null;
        const soft = <T,>(p: Promise<T>, fallback: T) =>
          p.catch((e) => {
            notice = errorMessage(e);
            return fallback;
          });
        const [messages, allShots, offset] = await Promise.all([
          soft<PhotoMessage[]>(listConversation(me, friendId), []),
          soft<HalfShot[]>(listShots(), []),
          soft(serverOffset(), 0),
        ]);
        const shots = allShots.filter((s) => s.sender === friendId || s.recipient === friendId);
        const urls = await soft(previewUrls(shots), new Map<string, string>());
        if (!cancelled) {
          setData({ friend, messages, shots, urls, now: Date.now() + offset, notice });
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

  // 맨 아래(최근)를 따라간다. 사진은 늦게 불러와져 높이가 늘어나므로 크기가 바뀔 때마다 다시 내려간다.
  // 위로 올려 예전 사진을 보는 중에는 끌어내리지 않는다.
  const stick = useRef(true);
  const listRef = useRef<HTMLOListElement>(null);
  const toBottom = () => window.scrollTo(0, document.documentElement.scrollHeight);
  useEffect(() => {
    const onScroll = () => {
      stick.current = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 120;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const count = (data?.messages.length ?? 0) + (data?.shots.length ?? 0);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    stick.current = true; // 처음 열었을 때와 새 항목이 붙었을 때
    toBottom();
    const ro = new ResizeObserver(() => stick.current && toBottom());
    ro.observe(list);
    return () => ro.disconnect();
  }, [count]);

  function seen(m: PhotoMessage) {
    if (m.recipient !== me || m.readAt || marked.current.has(m.id)) return;
    marked.current.add(m.id);
    markRead(me, [m.id]).catch(() => marked.current.delete(m.id)); // 실패하면 다음에 다시
  }

  async function postMine(m: PhotoMessage) {
    try {
      const res = await fetch(m.imageUrl);
      if (!res.ok) throw new Error("사진을 불러오지 못했어요.");
      setPosting({ blob: await res.blob(), takenAt: m.createdAt });
      setZoomed(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const header = (title: string) => (
    <header className="sticky top-0 z-10 flex h-14 flex-none items-center justify-between bg-background px-2">
      <Link href="/exchange" aria-label="목록으로" className="flex h-11 w-11 items-center justify-center">
        <ChevronLeftIcon className="h-6 w-6" />
      </Link>
      <h1 className="min-w-0 truncate text-lg font-extrabold">{title}</h1>
      <span aria-hidden className="w-11" />
    </header>
  );

  if (!data) {
    return (
      <>
        {header("")}
        <p role={error ? "alert" : "status"} className="px-4 py-6 text-sm">
          {error ?? "불러오는 중..."}
        </p>
      </>
    );
  }

  const items: Item[] = [
    ...data.messages.map((m) => ({ at: m.createdAt, key: m.id, message: m })),
    ...data.shots.map((s) => ({ at: s.created_at, key: s.id, shot: s })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const lastReceived = [...data.messages].reverse().find((m) => m.recipient === me);

  return (
    <>
      {header(displayName(data.friend))}
      <div className="flex flex-1 flex-col gap-4 px-4 pb-4">
        {(data.notice ?? error) && (
          <p role="alert" className="text-center text-sm text-red-600">
            {data.notice ?? error}
          </p>
        )}
        {items.length === 0 && (
          <p className="py-10 text-center text-sm" style={{ color: "var(--gray-text)" }}>
            아직 주고받은 사진이 없어요.
          </p>
        )}
        <ol ref={listRef} className="flex flex-col gap-4">
          {items.map((item, i) => {
            const mine = "message" in item ? item.message.sender === me : item.shot.sender === me;
            const day = dayLabel(item.at, data.now);
            const newDay = i === 0 || dayLabel(items[i - 1].at, data.now) !== day;
            const state = "shot" in item ? stateOf(item.shot, me, data.now) : null;
            return (
              <li key={item.key} data-side={mine ? "right" : "left"} data-kind={state ? "half" : "photo"} className="flex flex-col">
                {newDay && (
                  <p className="mb-3 text-center text-xs" style={{ color: "var(--gray-text)" }}>
                    {day}
                  </p>
                )}
                <figure className={`flex w-[72%] flex-col gap-1 ${mine ? "self-end" : "self-start"}`}>
                  {"message" in item ? (
                    <Photo
                      src={item.message.imageUrl}
                      alt={mine ? "보낸 사진" : "받은 사진"}
                      watch={!mine && !item.message.readAt}
                      onSeen={() => seen(item.message)}
                      onOpen={() => {
                        seen(item.message);
                        setZoomed(item.message);
                      }}
                    />
                  ) : (
                    <Link href={`/exchange/${item.shot.id}`} data-state={state} className="block overflow-hidden rounded-[16px] border">
                      {/* 완성 전에는 왼쪽 컷만 있고 오른쪽은 빈 칸이다. */}
                      <span className="flex bg-soft">
                        {state === "done" ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={data.urls.get(item.shot.id)} alt="함께 만든 사진" className={`block w-full object-cover ${layoutOf(item.shot) === "stack" ? "aspect-[3/8]" : "aspect-[3/2]"}`} />
                        ) : (
                          <span data-slots={layoutOf(item.shot)} className={`flex w-full ${layoutOf(item.shot) === "stack" ? "mx-auto max-w-[60%] flex-col" : ""}`}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={data.urls.get(item.shot.id)} alt="먼저 온 컷" className={`block aspect-[3/4] object-cover ${layoutOf(item.shot) === "stack" ? "w-full" : "w-1/2"}`} />
                            <span className={`flex aspect-[3/4] items-center justify-center border-dashed text-2xl font-extrabold ${layoutOf(item.shot) === "stack" ? "w-full border-t-2" : "w-1/2 border-l-2"}`}>?</span>
                          </span>
                        )}
                      </span>
                      <span className="flex min-h-11 items-center justify-between gap-2 px-3 text-sm font-bold">
                        <span>{state === "done" ? "함께 만든 사진" : STATE_LABEL[state!]}</span>
                        {(state === "new" || state === "reply" || state === "sent") && <span className="text-xs font-medium">{leftTime(item.shot.expires_at, data.now)}</span>}
                      </span>
                    </Link>
                  )}
                  <figcaption className={`px-1 text-xs ${mine ? "text-right" : ""}`} style={{ color: "var(--gray-text)" }}>
                    {clockLabel(item.at)}
                  </figcaption>
                </figure>
              </li>
            );
          })}
        </ol>
      </div>
      <div className="sticky bottom-0 grid grid-cols-[1fr_auto] gap-2 bg-background px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
        <Link
          href={`/shoot?to=${friendId}${lastReceived ? `&reply=${lastReceived.id}` : ""}`}
          className="flex h-12 items-center justify-center gap-2 rounded-full bg-foreground text-sm font-extrabold text-background"
        >
          <ReplyPhotoIcon className="h-6 w-6" />
          사진으로 답장
        </Link>
        <Link href={`/exchange/to/${friendId}`} className="flex h-12 items-center justify-center gap-2 rounded-full border px-4 text-sm font-bold">
          <FramesIcon className="h-6 w-6" />
          반쪽 보내기
        </Link>
      </div>

      {zoomed && (
        <div role="dialog" aria-label="사진 크게 보기" className="fixed inset-0 z-30 flex flex-col bg-black">
          <button type="button" onClick={() => setZoomed(null)} className="h-14 flex-none self-end px-5 font-bold text-white">
            닫기
          </button>
          <div className="flex min-h-0 flex-1 items-center justify-center px-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={zoomed.imageUrl} alt="크게 본 사진" className="max-h-full max-w-full object-contain" />
          </div>
          <div className="flex min-h-20 flex-none items-center justify-center px-4">
            {zoomed.sender === me && (
              <button type="button" onClick={() => void postMine(zoomed)} className="h-12 rounded-full bg-white px-8 text-sm font-extrabold text-black">
                feed에 올리기
              </button>
            )}
          </div>
        </div>
      )}
      {posting && <PostScreen blob={posting.blob} takenAt={posting.takenAt} onBack={() => setPosting(null)} />}
    </>
  );
}

export default function ChatView() {
  const { friend } = useParams<{ friend: string }>();
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
      <RequireLogin>
        <Inner key={friend} friendId={friend} />
      </RequireLogin>
    </div>
  );
}
