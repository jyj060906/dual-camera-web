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
