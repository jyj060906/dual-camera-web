"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { useAuth } from "@/lib/auth";
import { getScreenReady, markSplashDone, subscribeScreenReady } from "@/lib/splash";

// 첫 화면이 실제로 쓸 수 있게 되었을 때 시작 화면을 걷는다. 시간으로 정하지 않는다.
//  - 로그인 상태가 정해져야 한다(로그인 기능이 꺼진 환경은 바로).
//  - 로그인된 채 홈("/")으로 열렸으면, 홈이 목록과 첫 사진까지 받았다는 신호(markScreenReady)를 기다린다.
//  - 로그아웃 상태로 홈에 들어오면 로그인 화면으로 옮겨 간 뒤에 걷는다(중간 문구가 비치지 않게).
//  - 그 밖의 화면(로그인, 촬영 등)은 로그인 상태가 정해지면 된다.
export default function SplashController() {
  const { status, configured } = useAuth();
  const pathname = usePathname();
  const screenReady = useSyncExternalStore(subscribeScreenReady, getScreenReady, () => false);
  const redirecting = configured && status === "out" && pathname === "/";
  const waitsForHome = configured && status === "in" && pathname === "/";
  const ready = status !== "loading" && !redirecting && (!waitsForHome || screenReady);

  useEffect(() => {
    if (!ready) return;
    const id = requestAnimationFrame(() => {
      (window as unknown as { __appReady?: boolean }).__appReady = true;
      markSplashDone();
      const el = document.getElementById("splash");
      if (el) el.style.display = "none";
    });
    return () => cancelAnimationFrame(id);
  }, [ready]);

  return null;
}
