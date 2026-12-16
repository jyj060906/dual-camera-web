import { Suspense } from "react";
import HomeGate from "@/components/HomeGate";
import ShootRoute from "@/components/ShootRoute";

export const metadata = { title: "촬영 · 듀얼 카메라" };

export default function ShootPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 py-6">
      <HomeGate>
        {/* 주소의 to·reply는 요청 때 알 수 있어서 Suspense로 감싼다(Cache Components). */}
        <Suspense fallback={null}>
          <ShootRoute />
        </Suspense>
      </HomeGate>
    </main>
  );
}
