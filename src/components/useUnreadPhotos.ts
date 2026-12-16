"use client";

import { useEffect, useState } from "react";
import { EXCHANGE_CHANGED, countUnread, onNewPhoto } from "@/lib/exchange";
import { countNewHalves, onHalfChange } from "@/lib/half";

// 아직 열어 보지 않은 것의 수(홈의 빨간 점): 받은 사진 + 만료되지 않은 새 반쪽 사진.
export function useUnreadPhotos(userId: string | null): number {
  const [counts, setCounts] = useState({ photos: 0, halves: 0 });

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    // 알림 점이 실패해도 화면에는 문구를 내지 않는다. 한쪽 설정이 없어도 다른 쪽은 센다.
    const photos = () => {
      countUnread(userId)
        .then((n) => !cancelled && setCounts((c) => ({ ...c, photos: n })))
        .catch(() => undefined);
    };
    const halves = () => {
      countNewHalves(userId)
        .then((n) => !cancelled && setCounts((c) => ({ ...c, halves: n })))
        .catch(() => undefined);
    };
    photos();
    halves();
    const timer = setInterval(halves, 60_000); // 만료되면 점이 빠진다
    const offPhotos = onNewPhoto(photos);
    const offHalves = onHalfChange(halves);
    window.addEventListener(EXCHANGE_CHANGED, photos);
    return () => {
      cancelled = true;
      clearInterval(timer);
      offPhotos();
      offHalves();
      window.removeEventListener(EXCHANGE_CHANGED, photos);
    };
  }, [userId]);

  return userId ? counts.photos + counts.halves : 0;
}
