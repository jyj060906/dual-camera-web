import { Suspense } from "react";
import HalfSend from "@/components/HalfSend";

export const metadata = { title: "주고받기 · 듀얼 카메라" };

export default function Page() {
  return (
    <Suspense>
      <HalfSend />
    </Suspense>
  );
}
