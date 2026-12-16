"use client";

import { useEffect, useState } from "react";
import { EXCHANGE_CHANGED, countUnread } from "@/lib/exchange";
import { getSupabase } from "@/lib/supabase";

// 읽지 않은 받은 사진 수. 읽음 처리하면 바로, 새 사진이 오면 Realtime으로, 그 밖에는 화면에 다시 돌아올 때 갱신한다.
export function useUnreadPhotos(userId: string | null): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const refresh = () => {
      countUnread(userId)
        .then((n) => !cancelled && setCount(n))
        .catch(() => undefined); // 알림 점이 실패해도 화면에는 문구를 내지 않는다
    };
    refresh();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    window.addEventListener(EXCHANGE_CHANGED, refresh);
    document.addEventListener("visibilitychange", onVisible);
    const sb = getSupabase();
    let channel: ReturnType<typeof sb.channel> | null = null;
    try {
      channel = sb
        .channel(`photos-${userId}-${Math.random().toString(36).slice(2)}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "photo_messages" }, refresh)
        .subscribe();
    } catch {
      channel = null;
    }
    return () => {
      cancelled = true;
      window.removeEventListener(EXCHANGE_CHANGED, refresh);
      document.removeEventListener("visibilitychange", onVisible);
      if (channel) void sb.removeChannel(channel);
    };
  }, [userId]);

  return userId ? count : 0;
}
