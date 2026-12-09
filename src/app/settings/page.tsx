import PageShell from "@/components/PageShell";
import SettingsView from "@/components/SettingsView";

export const metadata = { title: "설정 · 듀얼 카메라" };

export default function SettingsPage() {
  return (
    <PageShell title="설정">
      <SettingsView />
    </PageShell>
  );
}
