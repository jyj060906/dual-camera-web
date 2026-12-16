"use client";

import { useEffect, useRef } from "react";

// 어안 미리보기: 저장할 때와 같은 방법으로 사진 층을 그려 원래 사진 위에 덮는다(손짓은 아래의 사진이 받는다).
export default function FisheyeLayer({ version, render }: { version: string; render: () => Promise<HTMLCanvasElement> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const job = useRef(0);
  const latest = useRef(render);
  useEffect(() => {
    latest.current = render;
  });
  useEffect(() => {
    const id = ++job.current;
    // 슬라이더를 끄는 동안에는 마지막 값만 그린다.
    const timer = setTimeout(() => {
      latest
        .current()
        .then((made) => {
          const canvas = ref.current;
          if (!canvas || id !== job.current) return;
          canvas.width = made.width;
          canvas.height = made.height;
          canvas.getContext("2d")!.drawImage(made, 0, 0);
          canvas.dataset.ready = version;
        })
        .catch(() => undefined);
    }, 120);
    return () => clearTimeout(timer);
  }, [version]);
  return <canvas ref={ref} data-fisheye aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}
