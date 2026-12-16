"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import {
  DUO_CHANGED,
  adjustDuo,
  cancelDuo,
  confirmDuo,
  download,
  finishDuo,
  onDuoChange,
  pingDuo,
  respondDuo,
  submitDuo,
  uploadOriginal,
  uploadResult,
  type DuoShoot,
} from "@/lib/duo";
import { DUO_H, DUO_W, NO_FIT, drawDuo, loadImage, type Fit } from "@/lib/duoImage";
import { errorMessage } from "@/lib/errors";
import { markRead } from "@/lib/exchange";
import { canvasToBlob } from "@/lib/exportImage";
import { getPerson, type Person } from "@/lib/social";
import { displayName } from "./Avatar";
import { dismissDuo } from "./DuoInvites";
import DualShot from "./DualShot";
import { DuoIcon } from "./icons";
import PostScreen from "./PostScreen";
import RequireLogin from "./RequireLogin";

const POLL_MS = 1200;
const STALE_MS = 8000; // 이 시간 동안 소식이 없으면 연결이 끊긴 것으로 본다
type Pose = "free" | "heart";

// 촬영 가이드: 저장되는 3:4 영역의 테두리, 상대 사진과 맞닿는 쪽, 손하트 반쪽 위치. 화면에만 그리고 저장하지 않는다.
function Guide({ side, pose }: { side: "left" | "right"; pose: Pose }) {
  const seam = side === "left" ? "right" : "left"; // 왼쪽 컷의 사람은 화면 오른쪽이 친구와 맞닿는다
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-[6]" data-guide data-seam={seam}>
      <div className="absolute inset-0 border-2 border-white/70" />
      <div className={`absolute inset-y-0 w-1.5 bg-white ${seam === "right" ? "right-0" : "left-0"}`} />
      <span className={`absolute top-16 rounded-full bg-black/65 px-3 py-1 text-xs font-bold text-white ${seam === "right" ? "right-3" : "left-3"}`}>
        {seam === "right" ? "친구 사진과 맞닿는 쪽 →" : "← 친구 사진과 맞닿는 쪽"}
      </span>
      {pose === "heart" && (
        <>
          {/* 두 사람의 반쪽이 같은 높이(62%)에서 가운데 선을 사이에 두고 만난다 */}
          <svg
            viewBox="0 0 50 90"
            data-half-heart={side}
            className={`absolute h-[30%] ${seam === "right" ? "right-0" : "left-0"}`}
            style={{ top: "47%", transform: side === "right" ? "scaleX(-1)" : undefined }}
          >
            <path d="M50 22C42 4 6 6 6 34c0 24 30 40 44 50" fill="none" stroke="#fff" strokeWidth="3.5" strokeDasharray="7 5" strokeLinecap="round" />
          </svg>
          <p className="absolute inset-x-3 top-[80%] rounded-[12px] bg-black/65 px-3 py-2 text-center text-xs font-bold text-white">
            {seam === "right" ? "화면 오른쪽으로" : "화면 왼쪽으로"} 손을 뻗어 반쪽 하트를 만들어 주세요
          </p>
        </>
      )}
    </div>
  );
}

// 완성 미리보기이자 저장할 이미지. 같은 캔버스를 그대로 올린다.
function DuoCanvas({ canvasRef, left, right, leftFit, rightFit }: { canvasRef: React.RefObject<HTMLCanvasElement | null>; left: HTMLImageElement; right: HTMLImageElement; leftFit: Fit; rightFit: Fit }) {
  useEffect(() => {
    if (canvasRef.current) drawDuo(canvasRef.current, left, right, leftFit, rightFit);
  }, [canvasRef, left, right, leftFit, rightFit]);
  return <canvas ref={canvasRef} role="img" aria-label="좌우 합성 미리보기" className="w-full rounded-[16px] bg-black" style={{ aspectRatio: `${DUO_W} / ${DUO_H}` }} />;
}

type Shot = { url: string; photoId: string };
const shotKey = (sid: string, me: string) => `duo-shot-${sid}-${me}`;
// 찍은 사진은 확정(업로드)이 끝날 때까지 이 탭에 남겨 둔다. 업로드가 실패하거나 화면에 다시 들어와도 그대로다.
const loadShot = (key: string): Shot | null => {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null") as Shot | null;
  } catch {
    return null;
  }
};
const storeShot = (key: string, shot: Shot | null) => {
  try {
    if (shot) sessionStorage.setItem(key, JSON.stringify(shot));
    else sessionStorage.removeItem(key);
  } catch {
    // 저장이 막혀 있으면 화면에 있는 동안만 남는다
  }
};

const btn = "flex h-12 w-full items-center justify-center gap-2 rounded-full border text-sm font-bold disabled:opacity-50";
const btnFill = `${btn} bg-foreground text-background`;

function Panel({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-10 text-center">
      <DuoIcon className="h-12 w-12" />
      <h1 className="text-lg font-extrabold" role="status">
        {title}
      </h1>
      {children}
    </div>
  );
}

function Inner({ sid }: { sid: string }) {
  const { user } = useAuth();
  const me = user!.id;
  const [shoot, setShoot] = useState<DuoShoot | null>(null);
  const [partner, setPartner] = useState<Person | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [netError, setNetError] = useState(false);
  const [shot, setShot] = useState<Shot | null>(() => loadShot(shotKey(sid, me)));
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [pose, setPose] = useState<Pose>("free");
  const cameraRef = useRef<string>("starting");

  const ping = useCallback(
    () =>
      pingDuo(sid, cameraRef.current).then(
        (s) => {
          setShoot(s);
          setNetError(false);
          setError(null);
        },
        (e) => {
          const msg = errorMessage(e);
          if (/서버 설정|친구끼리/.test(msg)) setError(msg);
          else setNetError(true);
        },
      ),
    [sid],
  );

  useEffect(() => {
    void ping();
    const t = setInterval(() => void ping(), POLL_MS);
    const off = onDuoChange(() => void ping());
    return () => {
      clearInterval(t);
      off();
    };
  }, [ping]);

  const onCameraState = useCallback(
    (state: "starting" | "ok" | "denied" | "off") => {
      cameraRef.current = state;
      void ping();
    },
    [ping],
  );

  const amHost = shoot?.host === me;
  const side: "left" | "right" = amHost ? "left" : "right";
  const otherId = shoot ? (amHost ? shoot.guest : shoot.host) : null;
  useEffect(() => {
    if (otherId) getPerson(otherId).then(setPartner).catch(() => undefined);
  }, [otherId]);
  const name = partner ? displayName(partner) : "친구";

  const myPhoto = shoot ? (amHost ? shoot.host_photo : shoot.guest_photo) : null;
  const otherPhoto = shoot ? (amHost ? shoot.guest_photo : shoot.host_photo) : null;
  const otherSeen = shoot ? (amHost ? shoot.guest_seen_at : shoot.host_seen_at) : null;
  const otherOnline = Boolean(otherSeen && shoot?.now && Date.parse(shoot.now) - Date.parse(otherSeen) < STALE_MS);
  const otherCamera = shoot ? (amHost ? shoot.guest_camera : shoot.host_camera) : "unknown";
  const otherState = otherPhoto ? "사진 확정" : !otherOnline ? "연결 끊김" : otherCamera === "denied" || otherCamera === "off" ? "카메라 사용 불가" : "촬영 중";

  function onShot(url: string) {
    const next = { url, photoId: crypto.randomUUID() };
    storeShot(shotKey(sid, me), next);
    setShot(next);
    setSendError(null);
    cameraRef.current = "ok"; // 사진을 확인하는 동안에는 카메라를 끄지만, 상대에게 "카메라 고장"으로 보이지 않게 한다.
  }
  function retake() {
    storeShot(shotKey(sid, me), null);
    setShot(null);
    setSendError(null);
  }
  // 내 사진만 올린다. 실패해도 찍은 사진은 그대로이고, 이미 확정한 친구의 사진에는 영향이 없다.
  async function usePhoto() {
    if (!shot || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const blob = await (await fetch(shot.url)).blob();
      await uploadOriginal(sid, me, shot.photoId, blob);
      setShoot(await submitDuo(sid, shot.photoId));
      storeShot(shotKey(sid, me), null);
      void ping();
    } catch (e) {
      setSendError(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  // ── 결과 확인: 두 원본을 받아 같은 화면을 만든다 ──
  const hostPhoto = shoot?.host_photo ?? null;
  const guestPhoto = shoot?.guest_photo ?? null;
  const bothIn = Boolean(shoot?.status === "accepted" && hostPhoto && guestPhoto);
  const [images, setImages] = useState<{ left: HTMLImageElement; right: HTMLImageElement } | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!bothIn || !hostPhoto || !guestPhoto) return;
    let cancelled = false;
    const urls: string[] = [];
    const get = async (path: string) => {
      const url = URL.createObjectURL(await download("duo", path));
      urls.push(url);
      return loadImage(url);
    };
    Promise.all([get(hostPhoto), get(guestPhoto)])
      .then(([left, right]) => {
        if (!cancelled) {
          setImages({ left, right });
          setImageError(null);
        }
      })
      .catch((e) => !cancelled && setImageError(errorMessage(e)));
    return () => {
      cancelled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [bothIn, hostPhoto, guestPhoto, attempt]);

  // 내 컷의 위치·확대. 움직이는 동안에는 바로 보여 주고, 손을 뗀 뒤 잠깐 있다가 서버에 올린다(친구 화면에도 반영).
  const serverMine = shoot ? (amHost ? shoot.host_fit : shoot.guest_fit) : NO_FIT;
  const serverOther = shoot ? (amHost ? shoot.guest_fit : shoot.host_fit) : NO_FIT;
  const [draft, setDraft] = useState<Fit | null>(null);
  const myFit = draft ?? serverMine;
  useEffect(() => {
    if (!draft) return;
    let cancelled = false;
    const t = setTimeout(() => {
      adjustDuo(sid, draft)
        .then((s) => {
          if (cancelled) return;
          setShoot((cur) => ({ ...s, now: cur?.now }));
          setDraft(null);
        })
        .catch((e) => !cancelled && setError(errorMessage(e)));
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [draft, sid]);
  // 값이 바뀌지 않으면 같은 객체를 유지해서 캔버스를 다시 그리지 않는다.
  const fitKey = (f: Fit) => `${f.x},${f.y},${f.zoom}`;
  const leftKey = fitKey(amHost ? myFit : serverOther);
  const rightKey = fitKey(amHost ? serverOther : myFit);
  const [leftFit, rightFit] = useFits(leftKey, rightKey);

  const myOk = Boolean(shoot && (amHost ? shoot.host_ok : shoot.guest_ok));
  const otherOk = Boolean(shoot && (amHost ? shoot.guest_ok : shoot.host_ok));
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // 둘 다 확인하면 저장한다. 초대한 사람의 휴대폰이 하고, 그쪽이 사라졌으면 친구가 대신한다. 몇 번을 해도 한 장만 남는다.
  const saveNow = Boolean(bothIn && shoot?.host_ok && shoot.guest_ok && images && (amHost || !otherOnline));
  const saving = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => {
    if (!saveNow || !otherId || saving.current || !canvasRef.current || !images) return;
    saving.current = true;
    (async () => {
      try {
        setSaveError(null);
        drawDuo(canvasRef.current!, images.left, images.right, leftFit, rightFit);
        const blob = await canvasToBlob(canvasRef.current!, "image/jpeg");
        await finishDuo(sid, await uploadResult(sid, me, otherId, blob));
        window.dispatchEvent(new Event(DUO_CHANGED));
      } catch (e) {
        setSaveError(errorMessage(e));
      } finally {
        saving.current = false;
      }
    })();
  }, [saveNow, otherId, sid, me, images, leftFit, rightFit, attempt]);

  // 완성: 두 사람 모두 저장된 같은 파일을 본다. feed에 올리기는 기존 게시 화면에서 직접 고른다.
  const done = shoot?.status === "done";
  const [result, setResult] = useState<{ blob: Blob; url: string } | null>(null);
  const [posting, setPosting] = useState(false);
  const host = shoot?.host;
  const guest = shoot?.guest;
  useEffect(() => {
    if (!done || !host || !guest) return;
    let url = "";
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      // 저장한 사람이 누구든 결과 파일은 <저장한 사람>/<상대>/<촬영 id>.jpg에 있다.
      for (const path of [`${host}/${guest}/${sid}.jpg`, `${guest}/${host}/${sid}.jpg`]) {
        try {
          const blob = await download("exchange", path);
          if (cancelled) return;
          url = URL.createObjectURL(blob);
          setResult({ blob, url });
          markRead(me, [sid]).catch(() => undefined);
          return;
        } catch {
          // 다른 경로를 본다
        }
      }
      if (!cancelled) timer = setTimeout(load, 1500);
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [done, host, guest, sid, me]);

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await ping();
      window.dispatchEvent(new Event(DUO_CHANGED));
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  const cancel = () => {
    dismissDuo(sid); // 내가 취소한 것은 알림으로 다시 알리지 않는다
    void act(() => cancelDuo(sid));
  };

  if (error && !shoot) {
    return (
      <Panel title={error}>
        <Link href="/exchange" className={btn}>
          주고받기로
        </Link>
      </Panel>
    );
  }
  if (!shoot) return <p className="text-sm text-zinc-500">불러오는 중...</p>;

  const back = (
    <Link href={`/exchange/${otherId}`} className={btn}>
      {name}와의 대화로
    </Link>
  );
  const cancelButton = (
    <button type="button" onClick={cancel} className="min-h-11 text-sm underline">
      같이 찍기 취소
    </button>
  );
  const position = side === "left" ? "왼쪽 컷" : "오른쪽 컷";

  if (shoot.status === "declined" || shoot.status === "canceled" || shoot.status === "expired") {
    const title =
      shoot.status === "declined" ? (amHost ? `${name}가 초대를 거절했어요` : "초대를 거절했어요") : shoot.status === "canceled" ? "같이 찍기가 취소됐어요" : "시간이 지나 만료됐어요";
    return <Panel title={title}>{back}</Panel>;
  }

  if (shoot.status === "invited") {
    return amHost ? (
      <Panel title="친구 응답 기다리는 중">
        <p className="text-sm">{name}에게 초대를 보냈어요. 5분 안에 응답이 없으면 만료돼요.</p>
        <p className="text-sm">내 위치: 왼쪽 컷</p>
        {cancelButton}
      </Panel>
    ) : (
      <Panel title={`${name}의 같이 찍기 초대`}>
        <p className="text-sm">각자 전면 카메라로 한 장씩 찍어 좌우로 붙여요. 내 사진은 오른쪽 컷이에요.</p>
        <button type="button" onClick={() => act(() => respondDuo(sid, true))} className={btnFill}>
          수락
        </button>
        <button type="button" onClick={() => act(() => respondDuo(sid, false))} className={btn}>
          거절
        </button>
        {error && <p className="text-sm text-red-500">{error}</p>}
      </Panel>
    );
  }

  if (done) {
    return (
      <div className="flex flex-col items-center gap-3">
        <h1 className="text-lg font-extrabold" role="status">
          같이 찍은 사진 완성
        </h1>
        {result ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={result.url} alt="같이 찍은 사진" className="w-full rounded-[16px]" />
            <p className="text-sm">두 사람의 주고받기에 저장됐어요.</p>
            <button type="button" onClick={() => setPosting(true)} className={btnFill}>
              feed에 올리기
            </button>
          </>
        ) : (
          <p className="text-sm text-zinc-500">결과를 불러오는 중...</p>
        )}
        {back}
        {posting && result && <PostScreen blob={result.blob} onBack={() => setPosting(false)} />}
      </div>
    );
  }

  if (bothIn) {
    const slider = (label: string, key: keyof Fit, min: number, max: number) => (
      <label className="flex items-center gap-3 text-sm">
        <span className="w-12 flex-none font-bold">{label}</span>
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={0.05}
          value={myFit[key]}
          onChange={(e) => setDraft({ ...myFit, [key]: Number(e.target.value) })}
          className="min-w-0 flex-1"
        />
      </label>
    );
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-center text-lg font-extrabold">결과 확인</h1>
        {images ? (
          <DuoCanvas canvasRef={canvasRef} left={images.left} right={images.right} leftFit={leftFit} rightFit={rightFit} />
        ) : (
          <p className="text-center text-sm text-zinc-500">{imageError ?? "두 사진을 불러오는 중..."}</p>
        )}
        <p className="text-center text-xs" style={{ color: "var(--gray-text)" }}>
          아래는 내 사진({position})만 움직여요. 얼굴 높이와 손이 만나는 위치를 맞춰 보세요. 위치는 확대한 만큼 옮길 수 있어요.
        </p>
        {slider("확대", "zoom", 1, 2)}
        {slider("좌우", "x", -1, 1)}
        {slider("위아래", "y", -1, 1)}
        {(saveError || error) && (
          <p role="alert" className="text-center text-sm text-red-500">
            {saveError ?? error}
          </p>
        )}
        {imageError || saveError ? (
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className={btnFill}>
            다시 시도
          </button>
        ) : (
          <button type="button" disabled={myOk || !images || draft !== null} onClick={() => act(() => confirmDuo(sid, shoot.fit_version))} className={btnFill}>
            {myOk ? (otherOk ? "저장하는 중..." : "친구 확인 기다리는 중") : "이 결과로 확인"}
          </button>
        )}
        <p role="status" className="text-center text-xs" style={{ color: "var(--gray-text)" }}>
          {name}: {otherOk ? "확인함" : otherOnline ? "확인 전" : "연결 끊김"}
        </p>
        <div className="text-center">{cancelButton}</div>
      </div>
    );
  }

  if (myPhoto) {
    return (
      <Panel title="친구 사진 기다리는 중">
        <p className="text-sm">
          {name}: {otherState}
        </p>
        {cancelButton}
      </Panel>
    );
  }

  if (shot) {
    return (
      <div className="flex flex-col items-center gap-3">
        <h1 className="text-lg font-extrabold">내 사진 확인 · {position}</h1>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={shot.url} alt="내가 찍은 사진" className="max-h-[55dvh] rounded-[16px] object-contain" />
        {sendError && (
          <p role="alert" className="text-sm text-red-500">
            {sendError}
          </p>
        )}
        <button type="button" onClick={usePhoto} disabled={sending} className={btnFill}>
          {sending ? "올리는 중..." : sendError ? "다시 시도" : "이 사진 사용"}
        </button>
        <button type="button" onClick={retake} disabled={sending} className={btn}>
          다시 찍기
        </button>
        {otherPhoto && <p className="text-sm">{name}는 사진을 확정했어요.</p>}
        {cancelButton}
      </div>
    );
  }

  return (
    <>
      <DualShot
        duo={{
          header: (
            <div className="flex flex-col items-end text-xs font-bold" role="status">
              <span className="text-base">{position}</span>
              <span style={{ color: "var(--gray-text)" }}>
                {netError ? "연결이 불안정해요. 다시 연결 중..." : `${name}: ${otherState}`}
              </span>
              <button type="button" onClick={cancel} className="min-h-8 underline">
                취소
              </button>
            </div>
          ),
          overlay: <Guide side={side} pose={pose} />,
          footer: (
            <div role="radiogroup" aria-label="포즈" className="flex flex-col gap-1">
              {(["free", "heart"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={pose === p}
                  onClick={() => setPose(p)}
                  className={`min-h-11 rounded-full border px-3 text-xs font-bold ${pose === p ? "bg-foreground text-background" : ""}`}
                >
                  {p === "free" ? "자유" : "손하트"}
                </button>
              ))}
            </div>
          ),
          onShot,
          onCameraState,
        }}
      />
    </>
  );
}

// 문자열 열쇠가 같으면 같은 Fit 객체를 돌려준다.
function useFits(leftKey: string, rightKey: string): [Fit, Fit] {
  return useMemo(() => {
    const parse = (k: string): Fit => {
      const [x, y, zoom] = k.split(",").map(Number);
      return { x, y, zoom };
    };
    return [parse(leftKey), parse(rightKey)];
  }, [leftKey, rightKey]);
}

export default function DuoSession() {
  const { id } = useParams<{ id: string }>();
  return (
    <RequireLogin>
      <Inner key={id} sid={id} />
    </RequireLogin>
  );
}
