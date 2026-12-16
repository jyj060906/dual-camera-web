"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { saveFile, timestampName } from "@/lib/exportImage";
import { completeHalf, download, getShot, layoutOf, leftTime, markSeen, onHalfChange, serverOffset, stateOf, type HalfShot } from "@/lib/half";
import { joinHalves, loadImage } from "@/lib/halfImage";
import { getPerson, type Person } from "@/lib/social";
import { displayName } from "./Avatar";
import HalfCapture from "./HalfCapture";
import PageShell from "./PageShell";
import PostScreen from "./PostScreen";
import RequireLogin from "./RequireLogin";

type Loaded = { shot: HalfShot | null; person: Person | null; offset: number; now: number };

// 주고받기 한 건: 받은 반쪽 확인 → 내 반쪽 찍기 → 완성본.
function Inner({ id }: { id: string }) {
  const { user } = useAuth();
  const me = user?.id ?? null;
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [images, setImages] = useState<{ path: string; url: string; blob: Blob } | null>(null);
  const [shooting, setShooting] = useState(false);
  const [posting, setPosting] = useState(false);
  const seen = useRef(false);

  const load = useCallback(async () => {
    if (!me) return;
    try {
      const [shot, offset] = await Promise.all([getShot(id), serverOffset()]);
      const person = shot ? await getPerson(shot.sender === me ? shot.recipient : shot.sender) : null;
      setData({ shot, person, offset, now: Date.now() + offset });
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id, me]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 서버에서 읽어 온 뒤에 상태를 바꾼다.
    void load();
    const timer = setInterval(load, 20_000);
    const off = onHalfChange(() => void load());
    return () => {
      clearInterval(timer);
      off();
    };
  }, [load]);

  // 완성 전에는 왼쪽 컷, 완성 뒤에는 완성본을 받는다.
  const shot = data?.shot ?? null;
  const path = shot ? (shot.result_path ?? shot.left_path) : null;
  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    let url: string | null = null;
    (async () => {
      try {
        const blob = await download(path);
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setImages({ path, url, blob });
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  const image = images && images.path === path ? images : null;

  // 첫 반쪽이 화면에 보이면 읽음. 기간은 늘어나지 않는다.
  const unseen = Boolean(shot && me && shot.recipient === me && shot.status === "waiting" && !shot.seen_at);
  function onImageShown() {
    if (!unseen || seen.current) return;
    seen.current = true;
    markSeen(id).catch(() => {
      seen.current = false;
    });
  }

  if (!data || !me) {
    return (
      <PageShell title="주고받기" backHref="/exchange" backLabel="목록">
        <p role={error ? "alert" : "status"} className="text-sm">
          {error ?? "불러오는 중..."}
        </p>
      </PageShell>
    );
  }
  if (!shot) {
    return (
      <PageShell title="주고받기" backHref="/exchange" backLabel="목록">
        <p role="alert" className="text-sm">
          볼 수 없는 사진이에요.
        </p>
      </PageShell>
    );
  }

  const name = data.person ? displayName(data.person) : "친구";
  const chat = data.person ? `/exchange/chat/${data.person.id}` : "/exchange";
  const state = stateOf(shot, me, data.now);
  const mine = shot.sender !== me;
  const layout = layoutOf(shot);
  const stack = layout === "stack";

  if (shooting && image && (state === "new" || state === "reply")) {
    return (
      <HalfCapture
        side="right"
        friendName={name}
        draftKey={`half-draft:${me}:reply:${id}`}
        leftSrc={image.url}
        fixedLayout={layout}
        submitLabel="완성하기"
        onCancel={() => setShooting(false)}
        onSubmit={async (d) => {
          const [left, right] = await Promise.all([loadImage(image.url), loadImage(URL.createObjectURL(d.image))]);
          const result = await joinHalves(left, right, layout);
          URL.revokeObjectURL(right.src);
          await completeHalf({ sid: id, me, photoId: d.photoId, resultId: d.resultId, image: d.image, result });
          await load();
          setShooting(false);
        }}
      />
    );
  }

  return (
    <PageShell title={name} backHref={chat} backLabel="대화">
      {state === "done" ? (
        <>
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image.url} alt={`${name}과(와) 함께 만든 사진`} data-result className={`mx-auto block rounded-[12px] ${stack ? "max-h-[65dvh] w-auto" : "w-full"}`} />
          ) : (
            <p className="text-sm">완성본을 불러오는 중...</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <button type="button" disabled={!image} onClick={() => image && void saveFile(image.blob, `${timestampName()}.jpg`)} className="h-12 rounded-full border text-sm font-bold disabled:opacity-50">
              저장
            </button>
            <button type="button" disabled={!image} onClick={() => setPosting(true)} className="h-12 rounded-full bg-foreground text-sm font-bold text-background disabled:opacity-50">
              feed에 올리기
            </button>
          </div>
        </>
      ) : (
        <>
          <div data-slots={layout} className={`mx-auto flex overflow-hidden rounded-[12px] bg-soft ${stack ? "w-1/2 flex-col" : "w-full"}`}>
            <div className={`aspect-[3/4] ${stack ? "w-full" : "w-1/2"}`}>
              {image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={image.url} alt="먼저 온 컷" onLoad={onImageShown} className="h-full w-full object-cover" />
              )}
            </div>
            <div data-empty-half className={`flex aspect-[3/4] items-center justify-center border-2 border-dashed p-3 text-center text-xs font-bold ${stack ? "w-full" : "w-1/2"}`} style={{ color: "var(--gray-text)" }}>
              {mine ? "내 반쪽 자리" : `${name}의 자리`}
            </div>
          </div>
          {state === "expired" ? (
            <p role="status" className="text-center text-sm font-bold">
              기간 만료 · 24시간이 지나 이어 찍을 수 없어요.
            </p>
          ) : (
            <p role="status" className="text-center text-sm font-bold">
              {leftTime(shot.expires_at, data.now)}
              {state === "sent" && ` · ${name}이(가) 찍기를 기다리는 중`}
            </p>
          )}
          {(state === "new" || state === "reply") && (
            <button type="button" disabled={!image} onClick={() => setShooting(true)} className="h-12 rounded-full bg-foreground text-sm font-bold text-background disabled:opacity-50">
              내 반쪽 찍기
            </button>
          )}
          {state === "expired" && (
            <Link href={chat} className="flex h-12 items-center justify-center rounded-full border text-sm font-bold">
              대화로
            </Link>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {posting && image && <PostScreen blob={image.blob} takenAt={shot.created_at} onBack={() => setPosting(false)} />}
    </PageShell>
  );
}

export default function HalfDetail() {
  const { id } = useParams<{ id: string }>();
  return (
    <RequireLogin>
      <Inner key={id} id={id} />
    </RequireLogin>
  );
}
