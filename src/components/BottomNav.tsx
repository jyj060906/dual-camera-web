"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { useNewComments } from "./useNewComments";

// 하단 탭 3개: 홈 / 촬영(가운데 큰 버튼) / 나. 로그인 화면에서는 보이지 않는다.
const HIDDEN = ["/login", "/auth"];

const iconProps = { width: 24, height: 24, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "aria-hidden": true } as const;

function FeedIcon({ on }: { on: boolean }) {
  return (
    <svg {...iconProps} strokeWidth={on ? 2.4 : 2}>
      <rect x="4" y="4" width="7" height="7" />
      <rect x="13" y="4" width="7" height="7" />
      <rect x="4" y="13" width="7" height="7" />
      <rect x="13" y="13" width="7" height="7" />
    </svg>
  );
}

function ShootIcon({ on }: { on: boolean }) {
  return (
    <svg {...iconProps} strokeWidth={on ? 2.4 : 2}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3" fill="currentColor" />
    </svg>
  );
}

function MeIcon({ on }: { on: boolean }) {
  return (
    <svg {...iconProps} strokeWidth={on ? 2.4 : 2}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" />
    </svg>
  );
}

export default function BottomNav() {
  const pathname = usePathname();
  const { user } = useAuth();
  // 내 게시물에 새 댓글이 달렸고 아직 '나' 화면을 보지 않았으면 '나' 탭에 점을 단다.
  const newComment = useNewComments(user?.id ?? null, pathname === "/me");
  if (HIDDEN.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;

  const isFeed = pathname === "/";
  const isShoot = pathname === "/shoot";
  const isMe = ["/me", "/profile", "/friends"].some((p) => pathname === p || pathname.startsWith(`${p}/`));
  // 시안의 하단 탭: 아이콘 + 이름, 같은 너비 3칸. 선택된 칸은 굵은 글자, 선택 색 바탕, 위쪽 굵은 선.
  const item = (on: boolean) =>
    `flex h-16 flex-1 flex-col items-center justify-center gap-1 text-xs ${
      on ? "bg-sel font-extrabold text-sel-ink shadow-[inset_0_3px_0_var(--foreground)]" : "font-medium text-gray-off"
    }`;

  return (
    <>
      {/* 고정된 탭이 내용을 가리지 않도록 자리를 비워 둔다 */}
      <div aria-hidden data-bottom-nav className="h-[calc(4rem+env(safe-area-inset-bottom))] flex-none" />
      <nav
        aria-label="주요 메뉴"
        data-bottom-nav
        className="fixed inset-x-0 bottom-0 z-20 border-t bg-background pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto flex max-w-xl items-stretch">
          <Link href="/" className={item(isFeed)} aria-current={isFeed ? "page" : undefined}>
            <FeedIcon on={isFeed} />
            피드
          </Link>
          <Link href="/shoot" className={item(isShoot)} aria-current={isShoot ? "page" : undefined}>
            <ShootIcon on={isShoot} />
            촬영
          </Link>
          <Link href="/me" className={item(isMe)} aria-current={isMe ? "page" : undefined}>
            <span className="relative">
              <MeIcon on={isMe} />
              {newComment && (
                <span
                  role="status"
                  aria-label="내 게시물에 새 댓글이 있어요"
                  className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full"
                  style={{ background: "#E5252A" }}
                />
              )}
            </span>
            나
          </Link>
        </div>
      </nav>
    </>
  );
}
