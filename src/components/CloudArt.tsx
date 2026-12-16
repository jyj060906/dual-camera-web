import { useId } from "react";
import { CLOUD_BORDER, CLOUD_H, CLOUD_PATH, CLOUD_TAIL, CLOUD_W, cloudImageBox, type CloudPhoto } from "@/lib/cloud";

// 구름 사진: 흰 테두리 → 구름 모양으로 자른 사진 → 꼬리
export default function CloudArt({ photo, tail }: { photo?: CloudPhoto; tail: boolean }) {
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
      {tail && CLOUD_TAIL.map((c) => <circle key={c.y} cx={c.x} cy={c.y} r={c.r} fill="#ffffff" />)}
    </svg>
  );
}
