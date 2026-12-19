"use client";

import { useCallback, useSyncExternalStore } from "react";

export type Theme = "light" | "dark";
export const THEME_KEY = "ac-theme";

// layout.tsx의 인라인 스크립트가 첫 화면 전에 같은 값을 data-theme에 넣어 깜빡임을 막는다.
export function readTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function apply(t: Theme) {
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute("content", t === "dark" ? "#000000" : "#ffffff");
}

const CHANGED = "ac-theme-changed";
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(CHANGED, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(CHANGED, cb);
  };
}

export function useTheme() {
  const theme = useSyncExternalStore<Theme>(subscribe, readTheme, () => "light");
  const choose = useCallback((t: Theme) => {
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch {
      // 저장이 막힌 브라우저에서는 이번 방문에만 적용된다.
    }
    apply(t);
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return { theme, choose };
}
