"use client";

import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { ALERT_RED } from "./HomeView";
import { ChevronRightIcon } from "./icons";
import { useUnreadPhotos } from "./useUnreadPhotos";

// 친구 화면 맨 위: 읽지 않은 사진이 있으면 주고받기로 가는 줄을 보여 준다(홈의 빨간 점을 눌러 들어온 사람을 위해).
export default function NewPhotosLink() {
  const { user } = useAuth();
  const unread = useUnreadPhotos(user?.id ?? null);
  if (unread === 0) return null;
  return (
    <Link href="/exchange" className="mb-4 flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-bold">
      <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: ALERT_RED }} />
      <span className="flex-1">새 사진 {unread}장 · 주고받기 열기</span>
      <ChevronRightIcon className="h-6 w-6" />
    </Link>
  );
}
