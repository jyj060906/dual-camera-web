import { memo } from "react";
import { artOf } from "@/lib/stickers";

// 도안 하나를 상자에 꽉 차게 그린다. hit이면 그려진 부분만 눌린다(프레임 장식의 빈 곳은 사진이 눌리게).
// 값이 같으면 다시 그리지 않는다(끄는 동안 도안 수십 개를 매번 계산하지 않게).
function StickerArt({ art, color, aspect, hit }: { art: string; color: string; aspect: number; hit?: boolean }) {
  const a = artOf(art, color, aspect);
  // eslint-disable-next-line @next/next/no-img-element
  if (a.image) return <img src={a.image} alt="" draggable={false} className="block h-full w-full object-contain" />;
  return (
    <svg viewBox={`0 0 ${a.w} ${a.h}`} className="block h-full w-full overflow-visible" aria-hidden style={hit ? { pointerEvents: "none" } : undefined}>
      {a.paths.map((p, i) => (
        <path key={i} d={p.d} fill={p.fill} style={hit ? { pointerEvents: "visiblePainted" } : undefined} />
      ))}
    </svg>
  );
}

export default memo(StickerArt);
