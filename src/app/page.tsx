import HomeGate from "@/components/HomeGate";
import HomeView from "@/components/HomeView";

export const metadata = { title: "홈 · 듀얼 카메라" };

export default function Home() {
  return (
    <HomeGate>
      <HomeView />
    </HomeGate>
  );
}
