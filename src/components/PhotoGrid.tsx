"use client";

import type { Post } from "@/lib/posts";

// 사진 격자: 3열. 사진은 원래 비율 그대로 보이고(자르거나 늘리지 않는다) 높이만 사진마다 다르다.
// 사진 순서(최신순)는 왼쪽부터 한 칸씩 번갈아 놓고, 열 안에서는 위에서 아래로 쌓는다. 메모는 사진 아래에 작게, 없으면 라벨도 없다.
export default function PhotoGrid({ posts, onOpen }: { posts: Post[]; onOpen: (p: Post) => void }) {
  return (
    <div className="grid grid-cols-3 items-start gap-x-2 px-2 pb-6 pt-4">
      {[0, 1, 2].map((col) => (
        <ul key={col} className="flex flex-col gap-4">
          {posts
            .filter((_, i) => i % 3 === col)
            .map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => onOpen(p)} className="block w-full text-left" aria-label={p.caption ? `게시물 열기: ${p.caption}` : "게시물 열기"}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={p.imageUrl}
                    alt={p.caption || "듀얼샷"}
                    loading="lazy"
                    draggable={false}
                    className="block h-auto w-full rounded-[12px] border border-foreground/25 bg-soft"
                    style={{ aspectRatio: "auto 3 / 4" }}
                  />
                  {p.caption && <span className="mt-1.5 line-clamp-2 break-words px-0.5 text-center text-[11px] leading-snug">{p.caption}</span>}
                </button>
              </li>
            ))}
        </ul>
      ))}
    </div>
  );
}
