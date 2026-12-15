"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth";

// 앱이 준비되면 시작 화면을 걷는다. 준비 = 로그인 상태가 정해짐(로그인 기능이 꺼진 환경은 바로).
// 로그아웃 상태로 홈("/")에 들어오면 로그인 화면으로 옮겨 가는 동안 중간 문구가 비치지 않도록, 옮겨 간 뒤에 걷는다.
// 시간을 일부러 끌지 않는다: 준비된 첫 프레임에 바로 걷는다.
export default function SplashController() {
  const { status, configured } = useAuth();
  const pathname = usePathname();
  const redirecting = configured && status === "out" && pathname === "/";
  const ready = status !== "loading" && !redirecting;

  useEffect(() => {
    if (!ready) return;
    const id = requestAnimationFrame(() => {
      (window as unknown as { __appReady?: boolean }).__appReady = true;
      const el = document.getElementById("splash");
      if (el) el.style.display = "none";
    });
    return () => cancelAnimationFrame(id);
  }, [ready]);

  return null;
}
