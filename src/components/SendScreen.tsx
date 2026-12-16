"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { sendPhoto } from "@/lib/exchange";
import { lockPageScroll } from "@/lib/visualViewport";
import Avatar, { displayName } from "./Avatar";
import { ChevronLeftIcon, ReplyPhotoIcon } from "./icons";
import type { SendTarget } from "./ShootRoute";

// 편집을 마친 사진을 친구에게 보내기 전 마지막 화면. 받는 사람을 확인하고 "보내기"를 눌렀을 때만 전송한다.
// 게시(개인 feed에 올리기)와는 별개다. 실패해도 사진은 그대로여서 다시 보낼 수 있다.
export default function SendScreen({ blob, target, onBack, onSent }: { blob: Blob; target: SendTarget; onBack: () => void; onSent: () => void }) {
  const { user } = useAuth();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false); // 연달아 누르는 것을 막는다(상태보다 먼저 반영된다)
  const [messageId] = useState(() => crypto.randomUUID()); // 다시 시도해도 같은 id라 두 번 저장되지 않는다

  useEffect(() => {
    const u = URL.createObjectURL(blob);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  useEffect(() => lockPageScroll(), []);

  async function send() {
    if (!user || !target.person || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      await sendPhoto({ id: messageId, me: user.id, friend: target.friendId, image: blob, replyTo: target.replyTo });
      onSent();
    } catch (e) {
      setError(errorMessage(e));
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-x-0 top-0 z-20 flex h-dvh flex-col bg-background">
      <header className="flex h-14 flex-none items-center justify-between px-2">
        <button type="button" onClick={onBack} disabled={busy} aria-label="편집으로 돌아가기" className="flex h-11 w-11 items-center justify-center disabled:opacity-50">
          <ChevronLeftIcon className="h-6 w-6" />
        </button>
        <h1 className="text-lg font-extrabold">보내기</h1>
        <span aria-hidden className="w-11" />
      </header>

      <div className="flex flex-none items-center gap-3 px-4 pb-3">
        {target.person && <Avatar person={target.person} size={36} />}
        <p className="min-w-0 flex-1 truncate text-sm">
          받는 사람 <b>{target.person ? displayName(target.person) : "확인 중..."}</b>
        </p>
        {target.replyImageUrl && (
          <span className="flex items-center gap-2 text-xs" style={{ color: "var(--gray-text)" }}>
            답장 대상
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={target.replyImageUrl} alt="답장할 사진" className="h-12 w-9 rounded-[12px] object-cover" />
          </span>
        )}
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center px-4">
        {url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="보낼 사진" className="max-h-full max-w-full rounded-[16px] object-contain" />
        )}
      </div>

      <div className="flex-none px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {(error || target.error) && (
          <p role="alert" className="mb-2 text-center text-sm text-red-500">
            {error ?? target.error}
          </p>
        )}
        <button
          type="button"
          onClick={send}
          disabled={busy || !target.person}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-foreground text-base font-extrabold text-background disabled:opacity-50"
        >
          <ReplyPhotoIcon className="h-6 w-6" />
          {busy ? "보내는 중..." : error ? "다시 보내기" : "보내기"}
        </button>
      </div>
    </div>
  );
}
