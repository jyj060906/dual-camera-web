// @Camera? 로고. 화면마다 같은 크기로 보이도록 크기와 자르는 위치를 여기 한 곳에서 정한다.
// 원본 비율(정사각형)은 그대로 두고, 글자가 있는 가운데 띠만 object-fit: cover로 보여 준다.
export const LOGO_BOX = { width: 108, height: 67 } as const;
export const LOGO_POSITION = "50% 42.683%";

export default function Logo({ className = "" }: { className?: string }) {
  const style = {
    width: LOGO_BOX.width,
    height: LOGO_BOX.height,
    objectFit: "cover" as const,
    objectPosition: LOGO_POSITION,
  };
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-light.png" alt="@Camera?" style={style} className={`logo-light block ${className}`} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-dark.png" alt="@Camera?" style={style} className={`logo-dark ${className}`} />
    </>
  );
}

// 글자 부분만 잘라 낸 작은 로고. 원본(512px) 안에서 글자가 차지하는 영역을 재 두고, 그 영역의 너비가 width가 되게 한다.
// 상자의 왼쪽 끝이 곧 글자의 왼쪽 끝이라서 글과 왼쪽을 맞출 수 있다.
const INK = { source: 512, x: 55, y: 125, width: 402, height: 262 } as const;

export function LogoMark({ width }: { width: number }) {
  const k = width / INK.width;
  const img = { width: INK.source * k, height: INK.source * k, marginLeft: -INK.x * k, marginTop: -INK.y * k, maxWidth: "none" };
  return (
    <span className="block overflow-hidden" style={{ width, height: INK.height * k }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-light.png" alt="@Camera?" style={img} className="logo-light block" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-dark.png" alt="@Camera?" style={img} className="logo-dark" />
    </span>
  );
}
