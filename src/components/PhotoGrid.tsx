"use client";

import type { Post } from "@/lib/posts";

// 내 게시물 격자: 3열, 같은 크기의 둥근 틀(3:4). 사진은 비율을 그대로 두고 틀 안에 전부 들어가게 맞춘다(자르지 않는다).
// 메모는 사진 아래 가운데에 작게 한 줄로 보이고, 길면 …으로 줄인다(전체는 상세 보기에서). 메모가 없어도 줄 높이는 비워 둬서 행이 맞는다.
export default function PhotoGrid({ posts, onOpen }: { posts: Post[]; onOpen: (p: Post) => void }) {
  return (
    <ul className="grid grid-cols-3 gap-x-2 gap-y-3 px-2 pb-6 pt-4">
      {posts.map((p) => (
        <li key={p.id} className="min-w-0">
          <button type="button" onClick={() => onOpen(p)} className="block w-full min-w-0 text-left" aria-label={p.caption ? `게시물 열기: ${p.caption}` : "게시물 열기"}>
            <span className="block aspect-[3/4] w-full overflow-hidden rounded-[12px] border border-foreground/25 bg-soft">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.imageUrl} alt={p.caption || "듀얼샷"} loading="lazy" draggable={false} className="block h-full w-full object-contain" />
            </span>
            <span className="mt-1.5 block h-4 truncate px-0.5 text-center text-[11px] leading-4">{p.caption}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
