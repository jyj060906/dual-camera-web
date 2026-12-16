"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { FramesIcon, GridIcon, HomeIcon } from "./icons";
import { useNewComments } from "./useNewComments";

// 하단 탭 3개: 홈 / 촬영 / feed. 로그인 화면과 사진 주고받기 화면에서는 보이지 않는다.
const HIDDEN = ["/login", "/auth", "/exchange"];

export default function BottomNav() {
  const pathname = usePathname();
  const { user } = useAuth();
  // 내 게시물에 새 댓글이 달렸고 아직 '나' 화면을 보지 않았으면 '나' 탭에 점을 단다.
  const newComment = useNewComments(user?.id ?? null, pathname === "/me");
  if (HIDDEN.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;

  const isHome = pathname === "/" || pathname.startsWith("/friends");
  const isShoot = pathname === "/shoot" || pathname.startsWith("/duo");
  const isFeed = ["/me", "/profile"].some((p) => pathname === p || pathname.startsWith(`${p}/`));
  // 선택된 탭은 채운 아이콘과 굵은 글자로 구분한다.
  const item = (on: boolean) => `flex h-16 min-w-11 flex-1 flex-col items-center justify-center gap-1 text-xs ${on ? "font-extrabold" : "font-medium"}`;

  return (
    <>
      {/* 고정된 탭이 내용을 가리지 않도록 자리를 비워 둔다 */}
      <div aria-hidden data-bottom-nav className="h-[calc(4rem+env(safe-area-inset-bottom))] flex-none" />
      <nav aria-label="주요 메뉴" data-bottom-nav className="fixed inset-x-0 bottom-0 z-20 bg-background pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-md items-stretch">
          <Link href="/" className={item(isHome)} aria-current={isHome ? "page" : undefined}>
            <HomeIcon filled={isHome} />
            홈
          </Link>
          <Link href="/shoot" className={item(isShoot)} aria-current={isShoot ? "page" : undefined}>
            <FramesIcon filled={isShoot} />
            촬영
          </Link>
          <Link href="/me" className={item(isFeed)} aria-current={isFeed ? "page" : undefined}>
            <span className="relative">
              <GridIcon filled={isFeed} />
              {newComment && (
                <span
                  role="status"
                  aria-label="내 게시물에 새 댓글이 있어요"
                  className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full"
                  style={{ background: "var(--foreground)" }}
                />
              )}
            </span>
            <span style={{ fontFamily: "var(--font-noto-sans-kr), sans-serif" }}>feed</span>
          </Link>
        </div>
      </nav>
    </>
  );
}
