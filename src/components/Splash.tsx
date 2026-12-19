import { SPLASH_LOGO, SPLASH_LOGO_SIZE } from "@/lib/splashLogo";

// 앱을 처음 열 때 보이는 시작 화면: 흰 바탕 한가운데에 로고. 서버가 HTML에 바로 담아 보내므로 로그인 상태나 첫 화면보다 먼저 보인다.
// 스타일은 전부 이 안에 있어서 CSS·글꼴·스크립트를 기다리지 않는다. 앱이 준비되면 SplashController가 숨긴다.
// 시작이 오래 끝나지 않으면(스크립트를 못 받는 등) 아래에 "다시 시도" 버튼을 보여 준다. 이것은 시작 화면을 얼마나 보여 줄지 정하는 시간이 아니라 막혔을 때의 탈출구이다.
const SHOW_RETRY_MS = 15_000;

export default function Splash() {
  return (
    <>
      <div
        id="splash"
        suppressHydrationWarning
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 2147483000,
          background: "#f4f2f2",
          color: "#000000",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={SPLASH_LOGO}
          alt="@Camera?"
          width={SPLASH_LOGO_SIZE.width}
          height={SPLASH_LOGO_SIZE.height}
          style={{ display: "block", width: 162, height: "auto", maxWidth: "60vw" }}
        />
        <p style={{ position: "absolute", left: 0, right: 0, bottom: "24%", margin: 0, textAlign: "center", font: "400 14px/18px sans-serif" }}>
          two lenses,
          <br />
          more perspectives.
        </p>
        <div id="splash-retry" hidden style={{ position: "absolute", left: 0, right: 0, bottom: "18%", textAlign: "center", font: "500 15px sans-serif" }}>
          <p style={{ margin: "0 0 12px" }}>시작이 오래 걸리고 있어요.</p>
          <button
            id="splash-retry-btn"
            type="button"
            style={{ height: 44, padding: "0 24px", background: "#000", color: "#fff", border: 0, borderRadius: 22, font: "700 15px sans-serif" }}
          >
            다시 시도
          </button>
        </div>
      </div>
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){var b=document.getElementById("splash-retry-btn");if(b)b.addEventListener("click",function(){location.reload()});setTimeout(function(){if(window.__appReady)return;var r=document.getElementById("splash-retry");if(r)r.hidden=false},${SHOW_RETRY_MS})})()`,
        }}
      />
    </>
  );
}
