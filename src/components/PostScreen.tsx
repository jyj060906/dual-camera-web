"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { EXPORT_HEIGHT, EXPORT_WIDTH, saveToDevice, timestampName } from "@/lib/exportImage";
import { CAPTION_MAX, DEFAULT_VISIBILITY, captionLength, clampCaption, VISIBILITY_LABEL, createPost, type Visibility } from "@/lib/posts";
import { lockPageScroll, readVisualViewport, subscribeVisualViewport } from "@/lib/visualViewport";
import Logo from "./Logo";

// 마지막 게시 화면: 맨 위 가운데에 로고, 그 아래 편집을 마친 사진, 사진 바로 아래 한 줄 메모, 맨 아래 가운데 POST 하나.
// 사진은 편집 화면에서 만든 이미지 그대로 올린다(미리보기 = 올라가는 이미지).
// 메모 입력창을 눌러 키보드가 올라와도 사진 크기는 그대로이고, 사진이 위로 올라가 메모·POST가 키보드 위에 보인다.
const LOGO_H = 67 + 8; // 로고 높이 + 위 여백
const LOGO_GAP = 16; // 로고 아래와 사진 사이에 더 띄우는 간격(사진 크기는 그대로)
const GAP = 12;

export default function PostScreen({ blob, takenAt, edited, onBack, onPosted }: { blob: Blob; takenAt?: string | null; edited?: boolean; onBack: () => void; onPosted?: () => void }) {
  const router = useRouter();
  const { status, user, configured } = useAuth();
  const [caption, setCaption] = useState("");
  const [visibility, setVisibility] = useState<Visibility>(DEFAULT_VISIBILITY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const u = URL.createObjectURL(blob);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);

  // 이 화면이 떠 있는 동안 뒤의 페이지가 스크롤되지 않게 한다.
  useEffect(() => lockPageScroll(), []);

  const vvKey = useSyncExternalStore(subscribeVisualViewport, readVisualViewport, () => "");
  const [vvTop, vvHeight] = vvKey ? vvKey.split("|").map(Number) : [0, 0];
  const [focused, setFocused] = useState(false);
  const keyboardOn = focused && vvHeight > 0;

  // 키보드가 사진을 가리면 사진 덩어리를 위로 올린다(크기는 그대로).
  const rootRef = useRef<HTMLDivElement>(null);
  const photoRef = useRef<HTMLDivElement>(null);
  const captionRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const cap = captionRef.current;
    const bottom = bottomRef.current;
    if (!cap || !bottom || !keyboardOn) {
      setShift((p) => (p ? 0 : p));
      return;
    }
    const bottom0 = cap.offsetTop + cap.offsetHeight; // 올리기 전 메모칸의 아래 끝
    const limit = vvHeight - bottom.offsetHeight - GAP;
    // 메모칸이 POST 위에 오도록 올리되, 메모칸이 맨 위(뒤로 가기 버튼 아래)를 넘어가지는 않게 한다.
    const next = Math.round(Math.max(Math.min(0, limit - bottom0), 56 - cap.offsetTop));
    setShift((p) => (Math.abs(p - next) < 0.5 ? p : next));
  });

  // 게시가 끝났는지. 끝난 뒤에는 POST가 없어지고, 사진 저장만 다시 할 수 있다(같은 글을 두 번 올리지 않는다).
  const [posted, setPosted] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "failed" | "cancelled">("idle");
  const fileName = useRef(`${timestampName()}.jpg`);

  const goHome = () => router.push("/"); // 올린 뒤에는 홈으로: 편집한 사진과 메모가 바로 보인다.

  // 게시한 것과 같은 이미지(blob)를 기기에 저장한다. 게시 직후 한 번 자동으로, 실패하거나 한 번 더 눌러야 하면 버튼으로.
  async function savePhoto(auto: boolean) {
    setSaveState("saving");
    try {
      const r = await saveToDevice(blob, fileName.current);
      if (r === "cancelled") {
        setSaveState("cancelled");
        return;
      }
      setSaveState("idle");
      if (auto) goHome();
      else setTimeout(goHome, 600);
    } catch {
      setSaveState("failed");
    }
  }

  async function post() {
    if (!user || busy || posted) return;
    setBusy(true);
    setError(null);
    try {
      await createPost(user.id, blob, caption, visibility, takenAt, edited);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      return;
    }
    setPosted(true);
    onPosted?.(); // 서버가 게시 성공을 확인했다
    setBusy(false);
    await savePhoto(true);
  }

  // 조합 중인 글자가 21번째로 잠깐 보여도 표시는 20을 넘지 않는다.
  const count = Math.min(captionLength(caption), CAPTION_MAX);
  const canPost = configured && status === "in" && Boolean(user);

  return (
    <div
      ref={rootRef}
      className="fixed inset-x-0 z-20 h-dvh overflow-hidden bg-background [container-type:size]"
      style={{ top: keyboardOn ? vvTop : 0 }}
    >
      <button
        type="button"
        onClick={onBack}
        disabled={busy || posted}
        aria-label="편집으로 돌아가기"
        className="absolute left-2 top-2 z-30 flex h-11 w-11 items-center justify-center text-2xl font-bold disabled:opacity-50"
      >
        ‹
      </button>

      <div style={{ transform: shift ? `translateY(${shift}px)` : undefined, transition: "transform 150ms ease-out" }}>
        <div className="flex justify-center pt-2" style={{ height: LOGO_H + LOGO_GAP }}>
          <Logo />
        </div>
        <div
          ref={photoRef}
          className="relative mx-auto"
          style={{
            // 로고 아래에서 메모·POST 자리를 뺀 만큼만 쓴다. 키보드와 상관없이 같은 크기다.
            height: `min(133.333cqw, calc(100cqh - ${LOGO_H}px - 16.5rem))`,
            aspectRatio: `${EXPORT_WIDTH} / ${EXPORT_HEIGHT}`,
          }}
        >
          {url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="편집한 사진" draggable={false} className="block h-full w-full rounded-[16px] object-contain" />
          )}
        </div>
        <div ref={captionRef} className="mx-auto w-full max-w-md px-4 pt-3">
  <div className="flex items-center gap-3 border-b">
    <input
      type="text"
      value={caption}
      onChange={(e) => {
        const v = e.target.value;
        // 한글을 조합하는 중에는 값을 건드리지 않는다(건드리면 조합이 끊긴다). 조합이 끝나면 아래에서 자른다.
        // 붙여넣기·영문 입력은 조합이 아니므로 바로 20자로 자른다.
        const composing = (e.nativeEvent as InputEvent).isComposing;
        setCaption(composing ? v.replace(/[\r\n]+/g, " ") : clampCaption(v));
      }}
      onCompositionEnd={(e) => setCaption(clampCaption(e.currentTarget.value))}
      readOnly={posted}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); // 키보드를 닫아 POST가 보이게 한다
      }}
      enterKeyHint="done"
      placeholder="Add a caption…"
      aria-label="메모"
      autoComplete="off"
      // 16px 미만이면 iOS Safari가 입력창을 누를 때 화면을 확대한다.
      className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-zinc-500"
      style={{ fontSize: 16 }}
    />
    <span aria-live="off" aria-label={`${count}자 / 최대 ${CAPTION_MAX}자`} className="flex-none text-xs tabular-nums" style={{ color: count >= CAPTION_MAX ? "var(--foreground)" : "var(--gray-text)" }}>
      {count}/{CAPTION_MAX}
    </span>
  </div>
        </div>
      </div>

      {/* POST와 공개 범위는 보이는 영역의 맨 아래(키보드 바로 위)에 붙는다. */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col justify-end"
        style={{ height: keyboardOn ? vvHeight : "100%" }}
      >
        <div
          ref={bottomRef}
          className="pointer-events-auto mx-auto flex w-full max-w-md flex-col items-center gap-3 bg-background px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2"
        >
          {posted ? (
            <div className="flex w-full flex-col items-center gap-2" role="status">
              <p className="text-sm font-bold">
                {saveState === "saving"
                  ? "사진을 저장하는 중…"
                  : saveState === "idle"
                    ? "게시했어요. 사진을 저장했어요."
                    : saveState === "cancelled"
                      ? "게시했어요. 사진은 아직 저장하지 않았어요."
                      : "게시했어요. 사진을 기기에 저장하지 못했어요."}
              </p>
              {(saveState === "failed" || saveState === "cancelled") && (
                <button type="button" onClick={() => void savePhoto(false)} className="h-12 w-44 bg-foreground text-base font-extrabold text-background">
                  Save Photo
                </button>
              )}
              <button type="button" onClick={goHome} disabled={saveState === "saving"} className="h-10 text-sm underline disabled:opacity-50">
                홈으로
              </button>
            </div>
          ) : canPost ? (
            <button
              type="button"
              onClick={post}
              disabled={busy}
              className="h-12 w-44 bg-foreground text-base font-extrabold tracking-wide text-background disabled:opacity-50"
            >
              {busy ? "…" : "POST"}
            </button>
          ) : (
            <p className="py-3 text-sm text-zinc-500">
              {configured ? (
                <>
                  올리려면 <Link href="/login" className="underline">로그인</Link>이 필요해요.
                </>
              ) : (
                "게시 기능이 설정되지 않았어요."
              )}
            </p>
          )}
          {!posted && (<div role="radiogroup" aria-label="공개 범위" className="flex gap-1 text-xs">
            {(Object.keys(VISIBILITY_LABEL) as Visibility[]).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={visibility === v}
                onClick={() => setVisibility(v)}
                className={`h-9 px-3 ${visibility === v ? "bg-sel font-bold text-sel-ink ring-1 ring-foreground" : "text-zinc-500"}`}
              >
                {VISIBILITY_LABEL[v]}
              </button>
            ))}
          </div>)}
          {error && (
            <p role="alert" className="text-sm text-red-500">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
