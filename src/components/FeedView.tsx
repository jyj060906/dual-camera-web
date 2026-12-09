"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";
import { listPostsBy, saveOrder, type Post } from "@/lib/posts";
import { displayName } from "./Avatar";
import MemoryCalendar from "./MemoryCalendar";
import PostViewer from "./PostViewer";
import RequireLogin from "./RequireLogin";

// 내 피드: feed-app 시안의 흑백 미니멀. 듀얼샷이 촘촘히 붙고 그리드/번호/스트립으로 볼 수 있다.
const INK = "var(--foreground)";
const GRAY = "var(--gray-text)";
const serif = {};
const numeric = {};

type ViewMode = "calendar" | "grid";
const VIEW_MODES: { id: ViewMode; label: string }[] = [
  { id: "grid", label: "게시물" },
  { id: "calendar", label: "달력" },
];

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
};

function move<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = list.slice();
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

function Inner() {
  const { profile, user } = useAuth();
  const userId = user?.id ?? null;
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState<Post | null>(null);
  const [mode, setMode] = useState<ViewMode>("grid");

  // 배치 편집 상태: draft가 null이 아니면 편집 중
  const [draft, setDraft] = useState<Post[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // 드래그 중에는 DOM 순서를 그대로 두고 CSS order로만 자리를 바꾼다.
  // (DOM 노드가 옮겨지면 브라우저가 포인터 캡처를 풀어서 드래그가 끊긴다.)
  const [dragBase, setDragBase] = useState<string[] | null>(null);
  const pointerY = useRef(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!userId) return;
        const list = await listPostsBy(userId);
        if (!cancelled) setPosts(list);
      } catch (e) {
        if (!cancelled) setLoadError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // 드래그 중 화면 가장자리에 가까워지면 스크롤한다(모바일에서 멀리 옮길 때 필요).
  useEffect(() => {
    if (!dragging) return;
    let raf = 0;
    const tick = () => {
      const y = pointerY.current;
      const edge = 90;
      if (y < edge) window.scrollBy(0, -Math.ceil((edge - y) / 6));
      else if (y > window.innerHeight - edge) window.scrollBy(0, Math.ceil((y - (window.innerHeight - edge)) / 6));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [dragging]);

  const closeViewer = useCallback(() => setOpen(null), []);

  if (loadError) return <p className="p-4 text-sm text-red-600">{loadError}</p>;
  if (!posts) return <p className="p-4 text-sm" style={{ color: INK }}>불러오는 중...</p>;

  const editing = draft !== null;
  const list = draft ?? posts;
  const changed = editing && draft.some((p, i) => p.id !== posts[i]?.id);

  function startEdit() {
    setDraft(posts);
    setSelected(null);
    setSaveError(null);
  }
  function cancelEdit() {
    setDraft(null);
    setDragBase(null);
    setSelected(null);
    setDragging(null);
  }
  async function commit() {
    if (!draft) return;
    if (!changed) return cancelEdit();
    setSaving(true);
    setSaveError(null);
    try {
      await saveOrder(draft.map((p) => p.id));
      setPosts(draft);
      cancelEdit();
    } catch (e) {
      setSaveError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  // 손잡이를 잡았을 때만 드래그한다. 셀의 나머지 부분은 평소처럼 스크롤된다.
  function onHandleDown(e: React.PointerEvent, id: string) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerY.current = e.clientY;
    setDragBase(draft?.map((p) => p.id) ?? null);
    setDragging(id);
    setSelected(id);
  }
  function onHandleMove(e: React.PointerEvent) {
    if (!dragging) return;
    pointerY.current = e.clientY;
    const target = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>("[data-post-id]")?.dataset.postId;
    if (!target || target === dragging) return;
    setDraft((d) => {
      if (!d) return d;
      return move(d, d.findIndex((p) => p.id === dragging), d.findIndex((p) => p.id === target));
    });
  }
  const onHandleUp = () => {
    setDragging(null);
    setDragBase(null);
  };

  const selectedIndex = selected && draft ? draft.findIndex((p) => p.id === selected) : -1;

  return (
    <div className="flex min-h-screen flex-col" style={{ background: "var(--background)", color: INK }}>
      <div className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col">
      <header>
        <div className="flex h-14 items-center justify-end px-2">
          <Link href="/settings" aria-label="설정" title="설정" className="flex h-11 w-11 items-center justify-center">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
              </svg>
          </Link>
        </div>
        <div className="flex items-center justify-between gap-3 px-4 pb-6 pt-1.5">
          <div className="min-w-0">
            <h1 className="truncate text-[28px] font-extrabold leading-[1.15] tracking-[-0.01em]">
              {displayName(profile ?? { nickname: "", username: null })}
            </h1>
            <p className="mt-[5px] truncate text-sm" style={{ color: GRAY }}>
              {profile?.username ? `@${profile.username}` : ""}
            </p>
            {profile?.bio && <p className="mt-1 text-[13px]" style={{ color: GRAY }}>{profile.bio.replace(/\s+/g, " ")}</p>}
          </div>
          {!editing && (
            <Link href="/profile" className="flex h-11 flex-none items-center bg-foreground px-[18px] text-sm font-bold text-background">
              프로필 수정
            </Link>
          )}
        </div>
      </header>

      {!editing && posts.length > 0 && (
        <div role="tablist" aria-label="보기 방식" className="flex h-12 border-y">
          {VIEW_MODES.map((m) => (
            <button
              key={m.id}
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`flex flex-1 items-center justify-center text-sm ${
                mode === m.id ? "bg-sel font-extrabold text-sel-ink shadow-[inset_0_-3px_0_var(--foreground)]" : "font-medium text-gray-off"
              }`}
            >
              {m.label}
            </button>
          ))}
          {posts.length > 1 && (
            <button onClick={startEdit} className="flex-1 border-l text-sm font-medium">
              순서 정리
            </button>
          )}
        </div>
      )}

      {posts.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-sm">
          <p style={serif}>아직 올린 사진이 없어요.</p>
          <Link href="/shoot" className="border px-4 py-2" style={{ borderColor: INK }}>
            듀얼샷 만들러 가기
          </Link>
        </div>
      ) : !editing && mode === "calendar" ? (
        <MemoryCalendar posts={posts} onOpen={setOpen} />
      ) : !editing ? (
        /* 게시물 그리드(시안 그대로). 번호는 내림차순: 맨 앞(가장 최근) 게시물이 가장 큰 번호이다. 3열, 열 사이 간격 0으로 가로 끝까지 붙는 4:3 썸네일, 행 간격 28px, 아래 가운데에 (1), (2)… */
        <ul className="grid grid-cols-3 gap-x-0 gap-y-7 pb-7 pt-[30px]">
          {list.map((p, i) => (
            <li key={p.id}>
              <button onClick={() => setOpen(p)} className="block w-full text-center" aria-label={`게시물 ${list.length - i} 열기`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.imageUrl} alt={p.caption || "듀얼샷"} className="block aspect-[4/3] w-full bg-soft object-cover" />
                <span className="mt-[7px] block text-[11px] font-medium leading-none">({list.length - i})</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <ul
          className="grid grid-cols-3 items-start sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
          style={{ gap: 3, paddingBottom: editing ? 150 : 24 }}
        >
          {(dragBase && draft
            ? dragBase.map((id) => draft.find((p) => p.id === id)!)
            : list
          ).map((p) => {
            const i = list.findIndex((x) => x.id === p.id);
            return (
            <li
              key={p.id}
              data-post-id={p.id}
              style={dragBase ? { order: i } : undefined}
              className={dragging === p.id ? "z-10 opacity-70" : ""}
            >
              {editing ? (
                <div
                  onClick={() => setSelected(p.id)}
                  className="relative aspect-[3/4] overflow-hidden bg-soft"
                  style={{ outline: selected === p.id ? `2px solid ${INK}` : "none", outlineOffset: -2 }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.imageUrl} alt={p.caption || "듀얼샷"} draggable={false} className="h-full w-full object-cover" />
                  <span className="absolute left-1 top-1 bg-background px-1 text-[10px]" style={numeric}>
                    {i + 1}
                  </span>
                  <button
                    aria-label={`${i + 1}번째 사진 끌어서 옮기기`}
                    onPointerDown={(e) => onHandleDown(e, p.id)}
                    onPointerMove={onHandleMove}
                    onPointerUp={onHandleUp}
                    onPointerCancel={onHandleUp}
                    className="absolute bottom-0 right-0 flex h-10 w-10 items-center justify-center bg-background text-lg"
                    style={{ touchAction: "none", cursor: "grab" }}
                  >
                    ⠿
                  </button>
                </div>
              ) : (
                <>
                  <button onClick={() => setOpen(p)} className="block w-full" aria-label={`${fmtDate(p.created_at)} 게시물 열기`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.imageUrl} alt={p.caption || "듀얼샷"} className="aspect-[3/4] w-full bg-soft object-cover" />
                  </button>
                </>
              )}
            </li>
            );
          })}
        </ul>
      )}

      </div>

      {editing && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 border-t p-3 text-sm" style={{ background: "var(--background)", borderColor: INK }}>
          <fieldset disabled className="flex items-center gap-2 text-xs opacity-70">
            <legend className="sr-only">순서 적용 범위</legend>
            <span>적용 범위</span>
            <label className="flex items-center gap-1"><input type="radio" disabled /> 내 피드만</label>
            <label className="flex items-center gap-1"><input type="radio" disabled /> 홈 피드도</label>
            <span>· 아직 정해지지 않았어요. 지금은 내 피드에만 쓰여요.</span>
          </fieldset>
          <div className="flex items-center gap-2">
            {selectedIndex >= 0 && draft ? (
              <>
                <span className="text-xs">{selectedIndex + 1}번째</span>
                <button
                  className="border px-2 py-1 disabled:opacity-40"
                  style={{ borderColor: INK }}
                  disabled={selectedIndex === 0}
                  onClick={() => setDraft((d) => d && move(d, selectedIndex, selectedIndex - 1))}
                >
                  ← 앞으로
                </button>
                <button
                  className="border px-2 py-1 disabled:opacity-40"
                  style={{ borderColor: INK }}
                  disabled={selectedIndex === draft.length - 1}
                  onClick={() => setDraft((d) => d && move(d, selectedIndex, selectedIndex + 1))}
                >
                  뒤로 →
                </button>
                <label className="flex items-center gap-1 text-xs">
                  번호로
                  <input
                    type="number"
                    min={1}
                    max={draft.length}
                    value={selectedIndex + 1}
                    onChange={(e) => {
                      const n = Math.min(draft.length, Math.max(1, Number(e.target.value) || 1));
                      setDraft((d) => d && move(d, selectedIndex, n - 1));
                    }}
                    className="w-14 border bg-transparent px-1 py-1"
                    style={{ borderColor: INK }}
                  />
                </label>
              </>
            ) : (
              <span className="text-xs">사진을 눌러 고르거나 ⠿를 끌어서 옮겨요.</span>
            )}
          </div>
          {saveError && <p className="text-xs text-red-600">{saveError}</p>}
          <div className="flex gap-2">
            <button onClick={cancelEdit} disabled={saving} className="flex-1 border py-2" style={{ borderColor: INK }}>
              취소
            </button>
            <button
              onClick={commit}
              disabled={saving}
              className="flex-1 py-2 text-background disabled:opacity-60"
              style={{ background: INK }}
            >
              {saving ? "저장하는 중..." : changed ? "순서 저장" : "완료"}
            </button>
          </div>
        </div>
      )}

      {open && (
        <PostViewer
          posts={posts}
          onDeleted={(id) => setPosts((cur) => cur && cur.filter((x) => x.id !== id))}
          startId={open.id}
          handle={profile?.username ? `@${profile.username}` : displayName(profile ?? { nickname: "", username: null })}
          onClose={closeViewer}
        />
      )}
    </div>
  );
}

export default function FeedView() {
  return (
    <RequireLogin>
      <Inner />
    </RequireLogin>
  );
}
