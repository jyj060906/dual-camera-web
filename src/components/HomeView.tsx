"use client";

import Link from "next/link";
import { useAuth } from "@/lib/auth";
import FriendFeed from "./FriendFeed";
import { ReplyPhotoIcon, StickerIcon, UsersIcon } from "./icons";
import Logo from "./Logo";
import { useNewHalves } from "./useNewHalves";
import { useRequestCount } from "./useRequestCount";

export const ALERT_RED = "#E65045"; // 새 반쪽 사진 알림 점과 눌린 하트에만 쓴다.
const COVER = "/home-cover.jpg";

// 홈: 로고·친구, 촬영 커버, 꾸미기·주고받기, 그 아래로 친구들의 게시물(feed).
export default function HomeView() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const requests = useRequestCount(userId);
  const newHalves = useNewHalves(userId);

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
        <section aria-label="촬영" className="relative aspect-[10/9] w-full flex-none overflow-hidden rounded-[16px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={COVER} alt="" className="h-full w-full object-cover" />
          <div aria-hidden className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/55 to-transparent" />
          <Link href="/shoot" className="absolute bottom-3 left-1/2 flex min-w-11 -translate-x-1/2 flex-col items-center gap-2 text-sm font-bold text-white">
            <span aria-hidden className="flex h-[68px] w-[68px] items-center justify-center rounded-full border-2 border-white">
              <span className="h-[56px] w-[56px] rounded-full bg-white" />
            </span>
            촬영 열기
          </Link>
        </section>

        <div className="grid grid-cols-2 gap-3">
          <Link href="/decorate" className="flex h-12 items-center justify-center gap-2 rounded-full border text-sm font-bold">
            <StickerIcon className="h-6 w-6" />
            꾸미기
          </Link>
          <Link href="/exchange" aria-label={newHalves > 0 ? `주고받기, 새 반쪽 사진 ${newHalves}장` : "주고받기"} className="relative flex h-12 items-center justify-center gap-2 rounded-full border text-sm font-bold">
            <ReplyPhotoIcon className="h-6 w-6" />
            주고받기
            {newHalves > 0 && <span aria-hidden data-dot="half" className="absolute right-4 top-2.5 h-2.5 w-2.5 rounded-full" style={{ background: ALERT_RED }} />}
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
