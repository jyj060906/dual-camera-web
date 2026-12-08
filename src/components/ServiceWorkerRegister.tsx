"use client";

import { useEffect } from "react";

// 배포본(https)에서만 서비스 워커를 등록한다. 개발 중에는 오래된 캐시가 남지 않도록 건너뛴다.
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/service-worker.js", { scope: "/", updateViaCache: "none" })
      .catch((e) => console.warn("서비스 워커 등록 실패", e));
  }, []);
  return null;
}
