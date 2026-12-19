// 탭에 쓰는 단순한 선 아이콘(24×24 기준, 선 1.75). 색은 글자색(currentColor)을 따른다. 크기는 className으로 정한다(기본 24px).
type IconProps = { className?: string };

function Svg({ className, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {children}
    </svg>
  );
}

// 큰 사진 위에 작은 사진이 올라간 모양
export const LayoutIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <rect x="3" y="3" width="18" height="18" rx="3" />
    <rect x="11" y="11" width="7" height="7" rx="1.5" />
  </Svg>
);

// 슬라이더 세 줄
export const AdjustIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M4 6h5M15 6h5M4 12h1.5M10.5 12H20M4 18h9.5M18.5 18H20" />
    <circle cx="12" cy="6" r="2.5" />
    <circle cx="8" cy="12" r="2.5" />
    <circle cx="16" cy="18" r="2.5" />
  </Svg>
);

// 글자 T
export const TextIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M5 7V5h14v2M12 5v14M9 19h6" />
  </Svg>
);

// 내려받기
export const SaveIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14" />
  </Svg>
);

// 친구(사람 둘)
export const UsersIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.9 2.1 6.5 5.5" />
    <circle cx="17" cy="9" r="2.5" />
    <path d="M17.5 14.2c2.2.2 3.6 1.8 4 4.3" />
  </Svg>
);

// 필터(겹친 동그라미 세 개)
export const FilterIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <circle cx="9" cy="10" r="5" />
    <circle cx="15" cy="10" r="5" />
    <circle cx="12" cy="15" r="5" />
  </Svg>
);

// 프레임(사각형 안의 사각형)
export const FrameIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <rect x="3" y="3" width="18" height="18" />
    <rect x="6" y="6" width="7" height="9" />
  </Svg>
);

// 크기 조절(대각선 양방향 화살표)
export const ResizeIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
  </Svg>
);

// 사진 자르기(자르기 모서리)
export const CropIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M7 3v14h14M3 7h14v14" />
  </Svg>
);

type TabIconProps = IconProps & { filled?: boolean };

// 홈(집). 선택되면 채운다.
export const HomeIcon = ({ className, filled }: TabIconProps) => (
  <Svg className={className}>
    <path d="M4 10.5 12 4l8 6.5V20h-5v-6h-6v6H4z" fill={filled ? "currentColor" : "none"} />
  </Svg>
);

// 촬영·친구 사진(겹친 프레임 두 개)
export const FramesIcon = ({ className, filled }: TabIconProps) => (
  <Svg className={className}>
    <path d="M7.5 7.5V5.5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
    <rect x="3.5" y="7.5" width="13" height="13" rx="2" fill={filled ? "currentColor" : "none"} />
  </Svg>
);

// feed(네 칸 격자)
export const GridIcon = ({ className, filled }: TabIconProps) => (
  <Svg className={className}>
    {[
      [4, 4],
      [13.5, 4],
      [4, 13.5],
      [13.5, 13.5],
    ].map(([x, y]) => (
      <rect key={`${x}-${y}`} x={x} y={y} width="6.5" height="6.5" rx="1.5" fill={filled ? "currentColor" : "none"} />
    ))}
  </Svg>
);

// 사진 답장(사진 프레임 + 돌아가는 화살표)
export const ReplyPhotoIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M12 16H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v4" />
    <path d="m3 13 4-4 4 4 2.5-2.5 2 2" />
    <path d="M20.5 14.5a3.5 3.5 0 0 1-3.5 4h-3m0 0 2.2-2.2M14 18.5l2.2 2.2" />
  </Svg>
);

export const ChevronRightIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="m9 5 7 7-7 7" />
  </Svg>
);

export const ChevronLeftIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="m15 5-7 7 7 7" />
  </Svg>
);

// 꾸미기(모서리가 접힌 스티커)
export const StickerIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M20 13V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7z" />
    <path d="M13 20v-5a2 2 0 0 1 2-2h5" />
  </Svg>
);

// 달력
export const CalendarIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <rect x="4" y="5.5" width="16" height="15" rx="2.5" />
    <path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4" />
  </Svg>
);

// 촬영(카메라 본체와 둥근 렌즈). 선택되면 본체를 채우고 렌즈는 바탕색 선으로 남긴다.
export const CameraIcon = ({ className, filled }: TabIconProps) => (
  <Svg className={className}>
    <path d="M3 9a2 2 0 0 1 2-2h2.5L9 4.5h6L16.5 7H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill={filled ? "currentColor" : "none"} />
    <circle cx="12" cy="13" r="3.5" stroke={filled ? "var(--background)" : "currentColor"} />
  </Svg>
);

// 그리기(펜)
export const PenIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M4 20l1.2-4.4L16 4.8a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.4 18.8zM14 7l3 3" />
  </Svg>
);

// 발견(네 꼭짓점 반짝임). 선택되면 채운다.
export const SparkleIcon = ({ className, filled }: TabIconProps) => (
  <Svg className={className}>
    <path d="M12 3c.8 5 2.2 6.4 7 9-4.8 2.6-6.2 4-7 9-.8-5-2.2-6.4-7-9 4.8-2.6 6.2-4 7-9z" fill={filled ? "currentColor" : "none"} />
  </Svg>
);

// 알림(종). 선택되면 채운다.
export const BellIcon = ({ className, filled }: TabIconProps) => (
  <Svg className={className}>
    <path d="M6 17v-6a6 6 0 0 1 12 0v6l1.5 2h-15zM10 21.5h4" fill={filled ? "currentColor" : "none"} />
  </Svg>
);

// 프로필(사람). 선택되면 머리를 채운다.
export const UserIcon = ({ className, filled }: TabIconProps) => (
  <Svg className={className}>
    <circle cx="12" cy="8" r="4" fill={filled ? "currentColor" : "none"} />
    <path d="M4.5 21c.6-4.2 3.6-6.2 7.5-6.2s6.9 2 7.5 6.2" />
  </Svg>
);

// 듀얼 촬영(세로 둥근 사각형 둘)
export const DualIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <rect x="3" y="5" width="7.5" height="14" rx="3.5" />
    <rect x="13.5" y="5" width="7.5" height="14" rx="3.5" />
  </Svg>
);
