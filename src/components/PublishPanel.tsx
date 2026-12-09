"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { CAPTION_MAX, DEFAULT_VISIBILITY, VISIBILITY_HINT, VISIBILITY_LABEL, createPost, type Visibility } from "@/lib/posts";

// 저장 탭의 "내 피드에 올리기". 합성이 끝난 이미지를 만드는 일은 부모(makeImage)가 한다.
export default function PublishPanel({ makeImage }: { makeImage: () => Promise<Blob> }) {
  const { status, user, configured } = useAuth();
  const [caption, setCaption] = useState("");
  const [visibility, setVisibility] = useState<Visibility>(DEFAULT_VISIBILITY);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (!configured) return null;
  if (status !== "in" || !user) {
    return (
      <p className="text-xs text-zinc-500">
        내 피드에 올리려면 <Link href="/login" className="underline">로그인</Link>이 필요해요.
      </p>
    );
  }

  async function publish() {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      await createPost(user.id, await makeImage(), caption, visibility);
      setDone(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <p className="text-sm">
        올렸어요. <Link href="/me" className="underline">내 사진 보기</Link>
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <span className="font-medium">내 피드에 올리기</span>
      <textarea
        value={caption}
        onChange={(e) => setCaption(e.target.value.slice(0, CAPTION_MAX))}
        placeholder="한 줄 메모 (선택)"
        rows={2}
        className="rounded-lg border p-2"
      />
      <div className="relative flex items-center gap-2">
        <span className="w-16">공개 범위</span>
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="min-h-11 border px-3 py-1 font-medium"
        >
          {VISIBILITY_LABEL[visibility]} ▾
        </button>
        {open && (
          <ul role="listbox" aria-label="공개 범위" className="absolute left-16 top-full z-10 mt-1 w-64 border bg-background shadow-sm">
            {(Object.keys(VISIBILITY_LABEL) as Visibility[]).map((v) => (
              <li key={v} role="option" aria-selected={visibility === v}>
                <button
                  type="button"
                  onClick={() => {
                    setVisibility(v);
                    setOpen(false);
                  }}
                  className={`block min-h-11 w-full px-3 py-2 text-left ${visibility === v ? "bg-zinc-100 font-medium" : ""}`}
                >
                  {VISIBILITY_LABEL[v]}
                  <span className="block text-xs text-zinc-500">{VISIBILITY_HINT[v]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button
        onClick={publish}
        disabled={busy}
        className="rounded-none border border-pink-500 py-2 font-medium text-pink-600 disabled:opacity-50"
      >
        {busy ? "올리는 중..." : "올리기"}
      </button>
      {error && <p className="text-red-500">{error}</p>}
    </div>
  );
}
