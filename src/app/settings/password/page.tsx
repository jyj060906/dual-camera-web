import PageShell from "@/components/PageShell";
import PasswordChange from "@/components/PasswordChange";

export const metadata = { title: "비밀번호 변경 · 듀얼 카메라" };

export default function PasswordPage() {
  return (
    <PageShell title="비밀번호 변경" backHref="/settings" backLabel="설정">
      <PasswordChange />
    </PageShell>
  );
}
