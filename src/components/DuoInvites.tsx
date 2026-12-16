"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { DUO_CHANGED, listRecentDuos, onDuoChange, respondDuo, type DuoShoot } from "@/lib/duo";
import { getPerson } from "@/lib/social";
import { displayName } from "./Avatar";
import { DuoIcon } from "./icons";

const POLL_MS = 5000;
const DISMISSED = "duo-dismissed";
const dismissedIds = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED) ?? "[]") as string[];
  } catch {
    return [];
  }
};
export function dismissDuo(id: string) {
  try {
    localStorage.setItem(DISMISSED, JSON.stringify([...dismissedIds(), id].slice(-30)));
  } catch {
    // 저장이 막혀 있으면 안내가 다시 보일 수 있다
  }
  window.dispatchEvent(new Event(DUO_CHANGED));
}

type Notice = { shoot: DuoShoot; kind: "invite" | "resume" | "canceled" | "expired" | "declined"; name: string };

// 어느 화면에서든 같이 찍기 초대를 확인하고 수락·거절한다. 취소·만료·거절도 여기서 알려 준다.
export default function DuoInvites() {
  const { user } = useAuth();
  const me = user?.id ?? null;
  const pathname = usePathname();
  const router = useRouter();
  const [notice, setNotice] = useState<Notice | null>(null);
  const hidden = ["/duo", "/shoot", "/login", "/auth"].some((p) => pathname === p || pathname.startsWith(`${p}/`));

  useEffect(() => {
    if (!me || hidden) return;
    let cancelled = false;
    const load = async () => {
      try {
        const dismissed = new Set(dismissedIds());
        const now = Date.now();
        let found: Omit<Notice, "name"> | null = null;
        for (const shoot of await listRecentDuos()) {
          if (dismissed.has(shoot.id)) continue;
          const host = shoot.host === me;
          const over = (shoot.status === "invited" || shoot.status === "accepted") && Date.parse(shoot.expires_at) < now && !(shoot.host_photo && shoot.guest_photo);
          const status = over ? "expired" : shoot.status;
          let kind: Notice["kind"] | null = null;
          if (status === "invited" && !host) kind = "invite";
          else if (status === "accepted" && !(host ? shoot.host_photo : shoot.guest_photo)) kind = "resume";
          else if (status === "canceled" || status === "expired") kind = status;
          else if (status === "declined" && host) kind = "declined";
          if (!kind) continue;
          // 지금 할 일(초대·이어서 하기)이 지난 소식보다 먼저다.
          if (kind === "invite" || kind === "resume") {
            found = { shoot, kind };
            break;
          }
          found ??= { shoot, kind };
        }
        if (!found) {
          if (!cancelled) setNotice(null);
          return;
        }
        const other = await getPerson(found.shoot.host === me ? found.shoot.guest : found.shoot.host);
        if (!cancelled) setNotice({ ...found, name: other ? displayName(other) : "친구" });
      } catch {
        if (!cancelled) setNotice(null); // 서버 설정 전에는 조용히 넘어간다
      }
    };
    void load();
    const t = setInterval(load, POLL_MS);
    const off = onDuoChange(() => void load());
    return () => {
      cancelled = true;
      clearInterval(t);
      off();
    };
  }, [me, hidden, pathname]);

  if (!me || hidden || !notice) return null;
  const { shoot, kind, name } = notice;
  const text = {
    invite: `${name}의 같이 찍기 초대`,
    resume: `${name}와 같이 찍기 진행 중`,
    canceled: `${name}와의 같이 찍기가 취소됐어요`,
    expired: `${name}와의 같이 찍기가 만료됐어요`,
    declined: `${name}가 같이 찍기를 거절했어요`,
  }[kind];
  const small = "flex h-11 items-center justify-center rounded-full border px-4 text-sm font-bold";

  return (
    // data-bottom-nav: 사진 편집 화면에서는 하단 메뉴와 함께 숨긴다.
    <div data-bottom-nav className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 px-4">
      <div role="alert" className="mx-auto flex max-w-md flex-wrap items-center gap-2 rounded-[16px] border bg-background p-3">
        <DuoIcon className="h-6 w-6 flex-none" />
        <span className="min-w-0 flex-1 text-sm font-bold">{text}</span>
        {kind === "invite" ? (
          <>
            <button
              type="button"
              className={`${small} bg-foreground text-background`}
              onClick={async () => {
                await respondDuo(shoot.id, true).catch(() => undefined);
                router.push(`/duo/${shoot.id}`);
              }}
            >
              수락
            </button>
            <button
              type="button"
              className={small}
              onClick={async () => {
                await respondDuo(shoot.id, false).catch(() => undefined);
                dismissDuo(shoot.id);
              }}
            >
              거절
            </button>
          </>
        ) : kind === "resume" ? (
          <Link href={`/duo/${shoot.id}`} className={`${small} bg-foreground text-background`}>
            들어가기
          </Link>
        ) : (
          <button type="button" className={small} onClick={() => dismissDuo(shoot.id)}>
            확인
          </button>
        )}
      </div>
    </div>
  );
}
