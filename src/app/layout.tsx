import type { Metadata, Viewport } from "next";
import {
  Anton,
  Bebas_Neue,
  Black_Han_Sans,
  Geist,
  Geist_Mono,
  Noto_Sans_KR,
  Noto_Serif_KR,
  Playfair_Display,
} from "next/font/google";
import "./globals.css";
import { Suspense } from "react";
import { AuthProvider } from "@/lib/auth";
import BottomNav from "@/components/BottomNav";
import DuoInvites from "@/components/DuoInvites";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import Splash from "@/components/Splash";
import SplashController from "@/components/SplashController";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// 화면 기본 글꼴: 영문·숫자는 Anton, 한글은 Noto Sans KR(Anton에 없는 글자는 Noto Sans KR로 넘어간다).
// 텍스트 글꼴 선택에서도 쓰이므로 변수 이름은 그대로 둔다.
const notoSansKr = Noto_Sans_KR({
  variable: "--font-noto-sans-kr",
  weight: ["400", "500", "700", "800"],
  subsets: ["latin"],
});
const notoSerifKr = Noto_Serif_KR({
  variable: "--font-noto-serif-kr",
  subsets: ["latin"],
  preload: false,
});
const blackHanSans = Black_Han_Sans({
  variable: "--font-black-han-sans",
  weight: "400",
  subsets: ["latin"],
  preload: false,
});
const anton = Anton({
  variable: "--font-anton",
  weight: "400",
  subsets: ["latin"],
});
const bebasNeue = Bebas_Neue({
  variable: "--font-bebas-neue",
  weight: "400",
  subsets: ["latin"],
  preload: false,
});
const playfair = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
  preload: false,
});

export const metadata: Metadata = {
  title: "듀얼 카메라",
  description: "전·후면 사진을 각각 찍어 합치는 듀얼샷",
  applicationName: "Dual-Camera",
  icons: { apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Dual-Camera", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  // 입력창을 누를 때 iOS Safari가 화면을 멋대로 확대하지 않게 한다. 사진의 두 손가락 확대는 앱이 직접 처리한다.
  maximumScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ko"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${notoSansKr.variable} ${notoSerifKr.variable} ${blackHanSans.variable} ${anton.variable} ${bebasNeue.variable} ${playfair.variable} h-full antialiased`}
    >
      <head>
        {/* 저장된 테마를 첫 화면 전에 적용한다(깜빡임 방지) */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("ac-theme")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        {/* 시작 화면: 맨 먼저 그려지고, 앱이 준비되면 SplashController가 숨긴다 */}
        <Splash />
        <AuthProvider>
          <Suspense fallback={null}>
            <SplashController />
          </Suspense>
          {children}
          {/* 현재 주소(usePathname)는 요청 때 정해지는 값이라 Suspense로 감싼다 */}
          <Suspense fallback={null}>
            <BottomNav />
            <DuoInvites />
          </Suspense>
        </AuthProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
