"use client";

import { useState } from "react";
import type { PickedPhoto } from "@/lib/photoSource";
import DualShot from "./DualShot";
import PageShell from "./PageShell";
import PhotoPicker from "./PhotoPicker";
import RequireLogin from "./RequireLogin";

// 꾸미기: 사진을 고르면 촬영 없이 편집기를 연다(스티커 도구가 먼저 보인다).
export default function DecorateView() {
  const [picked, setPicked] = useState<(PickedPhoto & { key: number }) | null>(null);
  if (picked) {
    return (
      <main className="flex w-full flex-1 flex-col">
        <DualShot key={picked.key} decorate={{ src: picked.src, ratio: picked.ratio, onBack: () => setPicked(null) }} />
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
