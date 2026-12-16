"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { listPostsBy, type Post } from "@/lib/posts";
import { photoFromBlob, photoFromUrl, type PickedPhoto } from "@/lib/photoSource";

// 내 feed의 최근 사진이나 기기 앨범에서 한 장을 고른다.
export default function PhotoPicker({ onPick }: { onPick: (p: PickedPhoto) => void }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const list = await listPostsBy(userId);
        list.sort((a, b) => b.created_at.localeCompare(a.created_at));
        if (!cancelled) setPosts(list.slice(0, 12));
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  async function use(load: () => Promise<PickedPhoto>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onPick(await load());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="h-12 rounded-full bg-foreground text-sm font-bold text-background disabled:opacity-50">
        {busy ? "여는 중..." : "앨범에서 고르기"}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        aria-label="앨범 사진 파일"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void use(() => photoFromBlob(file));
        }}
      />
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {userId && (
        <section aria-label="내 feed의 최근 사진">
          <h2 className="mb-2 text-sm font-bold">내 feed의 최근 사진</h2>
          {posts === null ? (
            <p className="text-sm" style={{ color: "var(--gray-text)" }}>
              {error ? "" : "불러오는 중..."}
            </p>
          ) : posts.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--gray-text)" }}>
              아직 올린 사진이 없어요. 앨범에서 골라 주세요.
            </p>
          ) : (
            <ul className="grid grid-cols-3 gap-2">
              {posts.map((p) => (
                <li key={p.id}>
                  <button type="button" disabled={busy} onClick={() => void use(() => photoFromUrl(p.imageUrl, p.takenAt ?? p.created_at))} aria-label={p.caption ? `사진 선택: ${p.caption}` : "사진 선택"} className="block w-full">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.imageUrl} alt="" className="block aspect-[3/4] w-full rounded-[12px] bg-soft object-contain" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
