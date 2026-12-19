"use client";

// 앱 전체에서 쓰는 탭 전환. 같은 너비로 나란히 놓은 둥근 알약 모양이다.
// 선택된 탭은 검은 알약 + 흰 글씨 + 굵게, 선택 안 된 탭은 투명 + 검은 글씨다.
export default function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  label?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="grid gap-1 rounded-full bg-soft p-1 text-sm"
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
    >
      {tabs.map((t) => {
        const on = value === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.id)}
            className={`h-11 rounded-full px-1 ${
              on ? "bg-foreground font-bold text-background" : "bg-transparent font-normal text-foreground"
            }`}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
