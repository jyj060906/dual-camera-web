"use client";

import Link from "next/link";
import { useAuth } from "@/lib/auth";
import FriendFeed from "./FriendFeed";
import { ReplyPhotoIcon, StickerIcon, UsersIcon } from "./icons";
import Logo from "./Logo";
import { useRequestCount } from "./useRequestCount";
import { useUnreadPhotos } from "./useUnreadPhotos";

export const ALERT_RED = "#E65045"; // 새 사진 알림 점과 눌린 하트에만 쓴다.
const MARKS = "/home-marks.png"; // 물음표 세 개

// 홈: 로고·친구, 촬영 커버, 꾸미기·주고받기, 그 아래로 친구들의 게시물(feed).
export default function HomeView() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const requests = useRequestCount(userId);
  const unread = useUnreadPhotos(userId);

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col pb-4">
      <header className="flex h-[72px] flex-none items-center justify-between px-4">
        <h1 className="-ml-1">
          <Logo />
        </h1>
        <Link href="/friends" aria-label={requests > 0 ? `친구, 새 요청 ${requests}개` : "친구"} title="친구" className="relative -mr-2 flex h-11 w-11 items-center justify-center">
          <UsersIcon className="h-6 w-6" />
          {requests > 0 && <span aria-hidden data-dot="request" className="absolute right-1 top-1.5 h-2.5 w-2.5 rounded-full bg-foreground" />}
        </Link>
      </header>

      <div className="flex flex-col gap-4 px-4">
        {/* 촬영 카드: 두 테마 모두 흰 바탕. 크기는 카드 너비(cqw) 기준이라 좁은 화면에서도 같은 구도다. 카드 높이는 90cqw. */}
        <section aria-label="촬영" className="relative aspect-[10/9] w-full flex-none overflow-hidden rounded-[16px] border border-[#e5e5e5] bg-white [container-type:inline-size]">
          {/* 물음표 묶음은 카드 전체의 가로·세로 가운데 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={MARKS} alt="" data-marks className="absolute left-1/2 top-1/2 w-[68cqw] -translate-x-1/2 -translate-y-1/2" />
          {/* 셔터 윗부분이 가운데 물음표의 아래 점에 살짝 겹친다(묶음 아래 끝 = 카드 가운데 + 물음표 높이의 절반). */}
          <Link href="/shoot" className="absolute left-1/2 flex min-w-11 -translate-x-1/2 flex-col items-center gap-[2.5cqw] text-sm font-bold text-black" style={{ top: "calc(45cqw + 34cqw * 702 / 1453 - 2cqw)" }}>
            <span aria-hidden data-shutter className="block h-[19cqw] w-[19cqw] rounded-full border-[0.8cqw] border-black bg-white" />
            촬영 열기
          </Link>
        </section>

        <div className="grid grid-cols-2 gap-3">
          <Link href="/decorate" className="flex h-12 items-center justify-center gap-2 rounded-full border text-sm font-bold">
            <StickerIcon className="h-6 w-6" />
            꾸미기
          </Link>
          <Link href="/exchange" aria-label={unread > 0 ? `주고받기, 새 사진 ${unread}장` : "주고받기"} className="relative flex h-12 items-center justify-center gap-2 rounded-full border text-sm font-bold">
            <ReplyPhotoIcon className="h-6 w-6" />
            주고받기
            {unread > 0 && <span aria-hidden data-dot="new" className="absolute right-4 top-2.5 h-2.5 w-2.5 rounded-full" style={{ background: ALERT_RED }} />}
          </Link>
        </div>
      </div>

      <section aria-label="feed" className="mt-4">
        <h2 className="px-4 text-xl font-extrabold" style={{ fontFamily: "var(--font-noto-sans-kr), sans-serif" }}>
          feed
        </h2>
        <FriendFeed />
      </section>
    </div>
  );
}
