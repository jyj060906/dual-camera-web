import { memo, useId } from "react";
import { CLOUD_BORDER, CLOUD_H, CLOUD_PATH, CLOUD_W, cloudImageBox, cloudTail, type CloudPhoto } from "@/lib/cloud";

// 구름 사진: 흰 테두리 → 구름 모양으로 자른 사진 → 꼬리
// 값이 같으면 다시 그리지 않는다(끄는 동안 도안 수십 개를 매번 계산하지 않게).
function CloudArt({ photo, tail, tailAngle }: { photo?: CloudPhoto; tail: boolean; tailAngle?: number }) {
  const id = `cloud${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const box = photo && cloudImageBox(photo);
  return (
    <svg viewBox={`0 0 ${CLOUD_W} ${CLOUD_H}`} className="block h-full w-full overflow-visible" aria-hidden>
      <clipPath id={id}>
        <path d={CLOUD_PATH} />
      </clipPath>
      <path d={CLOUD_PATH} fill="#ffffff" stroke="#ffffff" strokeWidth={CLOUD_BORDER} strokeLinejoin="round" />
      {photo && box ? (
        <g clipPath={`url(#${id})`}>
          <image href={photo.src} x={box.x} y={box.y} width={box.w} height={box.h} preserveAspectRatio="none" />
        </g>
      ) : (
        <path d={CLOUD_PATH} fill="#d9e4ee" />
      )}
      {tail && cloudTail(tailAngle).map((c) => <circle key={c.r} cx={c.x} cy={c.y} r={c.r} fill="#ffffff" />)}
    </svg>
  );
}

export default memo(CloudArt);
