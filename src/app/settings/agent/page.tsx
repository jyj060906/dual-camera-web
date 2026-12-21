import PageShell from "@/components/PageShell";
import AgentHistory from "@/components/AgentHistory";

export const metadata = { title: "사진 점검 기록 · 듀얼 카메라" };

export default function AgentPage() {
  return (
    <PageShell title="사진 점검 기록" backHref="/settings" backLabel="설정">
      <AgentHistory />
    </PageShell>
  );
}
