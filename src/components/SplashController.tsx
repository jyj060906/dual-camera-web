"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { useAuth } from "@/lib/auth";
import { getScreenReady, markSplashDone, subscribeScreenReady } from "@/lib/splash";

// 첫 화면이 실제로 쓸 수 있게 되었을 때 시작 화면을 걷는다(아래 최소 표시 시간만 지나면).
//  - 로그인 상태가 정해져야 한다(로그인 기능이 꺼진 환경은 바로).
//  - 로그인된 채 홈("/")으로 열렸으면, 홈이 목록과 첫 사진까지 받았다는 신호(markScreenReady)를 기다린다.
//  - 로그아웃 상태로 홈에 들어오면 로그인 화면으로 옮겨 간 뒤에 걷는다(중간 문구가 비치지 않게).
//  - 그 밖의 화면(로그인, 촬영 등)은 로그인 상태가 정해지면 된다.
// 로고가 너무 금방 사라지지 않도록 앱을 연 때부터 최소 2초는 보여 준다. 준비가 2초보다 오래 걸리면 더 기다리지 않고 준비되는 즉시 걷는다.
const MIN_VISIBLE_MS = 2000;

export default function SplashController() {
  const { status, configured } = useAuth();
  const pathname = usePathname();
  const screenReady = useSyncExternalStore(subscribeScreenReady, getScreenReady, () => false);
  const redirecting = configured && status === "out" && pathname === "/";
  const waitsForHome = configured && status === "in" && pathname === "/";
  const ready = status !== "loading" && !redirecting && (!waitsForHome || screenReady);

  useEffect(() => {
    if (!ready) return;
    const hide = () => {
      (window as unknown as { __appReady?: boolean }).__appReady = true;
      markSplashDone();
      const el = document.getElementById("splash");
      if (el) el.style.display = "none";
    };
    // performance.now()는 페이지를 연 때부터 흐른 시간이라, 그 시간이 2초에 못 미치면 모자란 만큼만 더 보여 준다.
    const wait = Math.max(0, MIN_VISIBLE_MS - performance.now());
    let id = 0;
    const timer = setTimeout(() => {
      id = requestAnimationFrame(hide);
    }, wait);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(id);
    };
  }, [ready]);

  return null;
}
