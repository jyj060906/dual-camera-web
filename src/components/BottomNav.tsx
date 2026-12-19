"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { BellIcon, DualIcon, HomeIcon, SparkleIcon, UserIcon } from "./icons";
import { useNewComments } from "./useNewComments";
import { useRequestCount } from "./useRequestCount";

// 하단 탭 5개: 홈 / 발견 / 듀얼 촬영(가운데 민트 알약) / 알림 / 프로필. 로그인 화면과 주고받기 화면에서는 보이지 않는다.
const HIDDEN = ["/login", "/auth", "/exchange"];

export default function BottomNav() {
  const pathname = usePathname();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  // 알림 탭의 점: 아직 확인하지 않은 새 댓글이나 받은 친구 요청이 있을 때.
  const newComment = useNewComments(userId, pathname === "/notifications");
  const requests = useRequestCount(userId);
  if (HIDDEN.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;

  const under = (...bases: string[]) => bases.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const isHome = pathname === "/" || under("/friends", "/decorate");
  const isDiscover = under("/discover");
  const isShoot = under("/shoot");
  const isNotice = under("/notifications");
  const isMe = under("/me", "/profile", "/settings", "/u");
  const hasNotice = !isNotice && (newComment || requests > 0);
  const item = (on: boolean) => `flex h-12 min-w-11 flex-1 flex-col items-center justify-center ${on ? "text-foreground" : "text-gray-off"}`;

  return (
    <>
      {/* 고정된 탭이 내용을 가리지 않도록 자리를 비워 둔다 */}
      <div aria-hidden data-bottom-nav className="h-[calc(4.5rem+env(safe-area-inset-bottom))] flex-none" />
      <nav aria-label="주요 메뉴" data-bottom-nav className="fixed inset-x-0 bottom-0 z-20 bg-background pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-md items-center px-3 pt-2.5">
          <Link href="/" aria-label="홈" className={item(isHome)} aria-current={isHome ? "page" : undefined}>
            <HomeIcon className="h-[26px] w-[26px]" filled={isHome} />
          </Link>
          <Link href="/discover" aria-label="발견" className={item(isDiscover)} aria-current={isDiscover ? "page" : undefined}>
            <SparkleIcon className="h-[26px] w-[26px]" filled={isDiscover} />
          </Link>
          <Link
            href="/shoot"
            aria-label="듀얼 촬영"
            aria-current={isShoot ? "page" : undefined}
            className="flex h-11 w-14 flex-none items-center justify-center rounded-[22px] bg-mint text-black"
          >
            <DualIcon className="h-[26px] w-[26px]" />
          </Link>
          <Link href="/notifications" aria-label={hasNotice ? "알림, 새 알림 있음" : "알림"} className={item(isNotice)} aria-current={isNotice ? "page" : undefined}>
            <span className="relative">
              <BellIcon className="h-[26px] w-[26px]" filled={isNotice} />
              {hasNotice && <span role="status" aria-label="새 알림이 있어요" className="absolute -right-0.5 top-0 h-2 w-2 rounded-full bg-foreground" />}
            </span>
          </Link>
          <Link href="/me" aria-label="프로필" className={item(isMe)} aria-current={isMe ? "page" : undefined}>
            <UserIcon className="h-[26px] w-[26px]" filled={isMe} />
          </Link>
        </div>
      </nav>
    </>
  );
}
