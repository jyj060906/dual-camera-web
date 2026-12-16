import { Suspense } from "react";
import DuoSession from "@/components/DuoSession";

export const metadata = { title: "같이 찍기 · 듀얼 카메라" };

// 촬영 id는 요청 때 알 수 있어서 Suspense로 감싼다(Cache Components).
export default function DuoPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 py-6">
      <Suspense fallback={<p className="text-sm text-zinc-500">불러오는 중...</p>}>
        <DuoSession />
      </Suspense>
    </main>
  );
}
