import { Suspense } from "react";
import ConversationView from "@/components/ConversationView";

export const metadata = { title: "주고받기 · 듀얼 카메라" };

// 친구 id는 요청 때 알 수 있어서 Suspense로 감싼다(Cache Components).
export default function ConversationPage() {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-zinc-500">불러오는 중...</p>}>
      <ConversationView />
    </Suspense>
  );
}
