import FriendFeed from "@/components/FriendFeed";
import PageShell from "@/components/PageShell";

export const metadata = { title: "친구 사진 · 듀얼 카메라" };

export default function FriendPhotosPage() {
  return (
    <PageShell title="친구 사진" backHref="/" backLabel="홈" bodyClassName="">
      <FriendFeed />
    </PageShell>
  );
}
