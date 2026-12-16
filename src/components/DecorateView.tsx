"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { PickedPhoto } from "@/lib/photoSource";
import DualShot from "./DualShot";
import PageShell from "./PageShell";
import PhotoPicker from "./PhotoPicker";
import RequireLogin from "./RequireLogin";

// 꾸미기: 사진을 고르면 촬영 없이 편집기를 연다(스티커 도구가 먼저 보인다).
export default function DecorateView() {
  const [picked, setPicked] = useState<(PickedPhoto & { key: number }) | null>(null);
  // 게시에 성공한 편집 세션은 화면을 벗어날 때 버린다(게시 화면이 떠 있는 동안에는 저장을 마저 해야 해서 남겨 둔다).
  // 이 화면은 다른 화면으로 가도 숨겨진 채 남아 있어서, 숨겨질 때 정리 함수가 불린다. 취소·실패한 편집은 그대로 남는다.
  const posted = useRef(false);
  useLayoutEffect(
    () => () => {
      if (!posted.current) return;
      posted.current = false;
      setPicked(null);
    },
    [],
  );

  if (picked) {
    return (
      <main className="flex w-full flex-1 flex-col">
        <DualShot
          key={picked.key}
          decorate={{
            src: picked.src,
            ratio: picked.ratio,
            takenAt: picked.takenAt,
            onBack: () => setPicked(null),
            onPosted: () => {
              posted.current = true;
            },
          }}
        />
      </main>
    );
  }
  return (
    <PageShell title="꾸미기" backHref="/" backLabel="홈">
      <RequireLogin>
        <PhotoPicker onPick={(p) => setPicked({ ...p, key: Date.now() })} />
      </RequireLogin>
    </PageShell>
  );
}
