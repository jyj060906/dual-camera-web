"use client";

import { useEffect, useState } from "react";
import { countNewHalves, onHalfChange } from "@/lib/half";

// 확인하지 않은 받은 반쪽 수(홈의 빨간 점). 만료되면 1분 안에 빠진다.
export function useNewHalves(userId: string | null): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const refresh = () => {
      countNewHalves(userId)
        .then((n) => !cancelled && setCount(n))
        .catch(() => undefined); // 알림 점이 실패해도 화면에는 문구를 내지 않는다
    };
    refresh();
    const timer = setInterval(refresh, 60_000);
    const off = onHalfChange(refresh);
    return () => {
      cancelled = true;
      clearInterval(timer);
      off();
    };
  }, [userId]);

  return userId ? count : 0;
}
