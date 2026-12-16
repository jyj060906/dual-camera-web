"use client";

import { useMemo, useState } from "react";
import type { Post } from "@/lib/posts";
import { useMounted } from "@/lib/useMounted";
import { ChevronLeftIcon, ChevronRightIcon } from "./icons";

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const key = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
// 사진을 찍은 시각. 없는 예전 게시물은 저장일. 날짜는 보는 기기의 시간대로 나눈다.
const shotTime = (p: Post) => new Date(p.takenAt ?? p.created_at);

// 그 달에서 처음에 고를 날: 사진이 있는 가장 최근 날, 없으면 1일.
function latestDay(posts: Post[], month: Date): number {
  const days = posts.map(shotTime).filter((d) => d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth());
  return days.length ? Math.max(...days.map((d) => d.getDate())) : 1;
}

// 추억 달력: 내 사진이 찍은 날짜별로 모인다. 날짜를 누르면 달력 바로 아래에 그날의 사진이 보인다.
export default function MemoryCalendar({ posts, onOpen }: { posts: Post[]; onOpen: (post: Post) => void }) {
  // 달과 고른 날짜는 늘 함께 바꾼다(다른 달의 날짜가 남지 않게).
  const [view, setView] = useState(() => {
    const d = posts.length ? new Date(Math.max(...posts.map((p) => shotTime(p).getTime()))) : new Date();
    const month = new Date(d.getFullYear(), d.getMonth(), 1);
    return { month, day: latestDay(posts, month) };
  });

  // 날짜별 사진(최근에 찍은 것부터). 칸에는 그날의 가장 최근 사진을 보여 준다.
  const byDay = useMemo(() => {
    const m = new Map<string, Post[]>();
    for (const p of posts) {
      const k = key(shotTime(p));
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    for (const list of m.values()) list.sort((a, b) => +shotTime(b) - +shotTime(a));
    return m;
  }, [posts]);

  const year = view.month.getFullYear();
  const mon = view.month.getMonth();
  const first = new Date(year, mon, 1).getDay();
  const days = new Date(year, mon + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((first + days) / 7) * 7 }, (_, i) => i - first + 1);
  const mounted = useMounted();
  const today = mounted ? key(new Date()) : ""; // 오늘 표시는 브라우저에 붙은 뒤에만 계산한다

  const selected = new Date(year, mon, view.day);
  const list = byDay.get(key(selected)) ?? [];
  const label = `${mon + 1}.${view.day} (${WEEK[selected.getDay()]})`;
  const move = (by: number) => {
    const month = new Date(year, mon + by, 1);
    setView({ month, day: latestDay(posts, month) });
  };

  return (
    <section aria-label="추억 달력" className="px-4 pb-6 pt-3">
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => move(-1)} aria-label="이전 달" className="flex h-11 w-11 items-center justify-center">
          <ChevronLeftIcon className="h-6 w-6" />
        </button>
        <p className="text-lg font-extrabold" aria-live="polite">
          {year}.{String(mon + 1).padStart(2, "0")}
        </p>
        <button type="button" onClick={() => move(1)} aria-label="다음 달" className="flex h-11 w-11 items-center justify-center">
          <ChevronRightIcon className="h-6 w-6" />
        </button>
      </div>

      <div className="mt-1 grid grid-cols-7 gap-1 text-center text-xs" style={{ color: "var(--gray-text)" }}>
        {WEEK.map((w) => (
          <span key={w} className="py-1">
            {w}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (d < 1 || d > days) return <span key={i} aria-hidden className="aspect-square" />;
          const k = key(new Date(year, mon, d));
          const dayPosts = byDay.get(k);
          const cover = dayPosts?.[0];
          const on = d === view.day;
          return (
            <button
              key={i}
              type="button"
              onClick={() => setView({ month: view.month, day: d })}
              aria-pressed={on}
              aria-label={`${mon + 1}월 ${d}일, 사진 ${dayPosts?.length ?? 0}장`}
              className={`relative aspect-square overflow-hidden rounded-[12px] text-sm ${on ? "border-2 border-foreground" : "border-2 border-transparent"}`}
            >
              {cover ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cover.imageUrl} alt="" className="h-full w-full object-cover" />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/25 font-extrabold text-white">{d}</span>
                </>
              ) : (
                <span className={k === today ? "font-extrabold underline underline-offset-4" : ""}>{d}</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-4 rounded-[16px] bg-soft p-3" data-day-photos>
        <h2 className="text-base font-extrabold" aria-live="polite">
          {label}
          {list.length > 0 && ` · ${list.length}장`}
        </h2>
        {list.length === 0 ? (
          <p className="py-6 text-center text-sm" style={{ color: "var(--gray-text)" }}>
            이날 찍은 사진이 없어요
          </p>
        ) : (
          <ul className="mt-2 grid grid-cols-3 gap-2">
            {list.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => onOpen(p)} aria-label={p.caption ? `사진 열기: ${p.caption}` : "사진 열기"} className="block w-full">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.imageUrl} alt={p.caption || "듀얼샷"} className="block aspect-square w-full rounded-[12px] border border-foreground/25 object-cover" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
