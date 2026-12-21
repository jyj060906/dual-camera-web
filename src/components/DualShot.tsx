"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { TextureLayers, type TextureId } from "./textures";
import { AdjustIcon, CropIcon, FilterIcon, FrameIcon, MatchIcon, PenIcon, ResizeIcon, StickerIcon, TextIcon } from "./icons";
import { SLOT_NAME, matchPhotos, type MatchReport } from "@/lib/colorMatch";
import { analyzeQuality, brightenTo } from "@/lib/quality";
import PostScreen from "./PostScreen";
import StickerArt from "./StickerArt";
import FisheyeLayer from "./FisheyeLayer";
import { NO_FISHEYE, type Fisheye } from "@/lib/fisheye";
import DrawLayer, { NO_ZOOM, ZOOM_MAX, type Zoom } from "./DrawLayer";
import { DEFAULT_ERASER, DEFAULT_PENS, DEFAULT_SOFTEN, PENS, PEN_COLORS, type PenKind, type PenSetting, type Stroke } from "@/lib/drawing";
import SendScreen from "./SendScreen";
import type { SendTarget } from "./ShootRoute";
import { displayName } from "./Avatar";
import { useRouter } from "next/navigation";
import CloudArt from "./CloudArt";
import CutoutMaker from "./CutoutMaker";
import { styleCutout, type Cutout } from "@/lib/cutout";
import PhotoPicker from "./PhotoPicker";
import { CLOUD_W, CLOUD_ZOOM_MAX, TAIL_DOWN, moveCloudPhoto } from "@/lib/cloud";
import { CATALOG, SHAPE_COLORS, STICKER_SIZE_MAX, STICKER_SIZE_MIN, artOf, isCloud, kindOf, labelOf, newSticker, type Sticker, type StickerKind } from "@/lib/stickers";
import { lockPageScroll, readVisualViewport, subscribeVisualViewport } from "@/lib/visualViewport";
import PrivacyCheck from "./PrivacyCheck";
import CameraHelp from "./CameraHelp";
import Logo from "./Logo";
import {
  applyZoom,
  detectWide,
  endedProblem,
  digitalZoomOf,
  openCamera,
  cameraProblem,
  isInAppBrowser,
  type CameraProblem,
  usesWideLens,
  zoomChoices,
  type Facing,
  type WideSupport,
} from "@/lib/camera";
import {
  CORNERS,
  computeXform,
  coverOf,
  cornerPoint,
  dragCorner,
  dragFrameCorner,
  panXform,
  toZoomOnly,
  ZOOM_ONLY_MIN,
  type Corner,
  type Cover,
  type Pt,
} from "@/lib/gesture";
import PhotoImg from "./PhotoImg";
import { useMounted } from "@/lib/useMounted";
import {
  EXPORT_WIDTH,
  canvasToBlob,
  saveFile,
  renderDualShot,
  timestampName,
} from "@/lib/exportImage";
import {
  FILTERS,
  FONTS,
  BORDER_THICKNESS_MAX,
  BORDER_THICKNESS_MIN,
  DEFAULT_BORDER,
  OUTLINE_WIDTH_EM,
  TEXT_SIZE_MAX,
  TEXT_SCALE_MAX,
  TEXT_SCALE_MIN,
  TEXT_SIZE_MIN,
  NO_ADJUST,
  NO_XFORM,
  XFORM_SCALE_MAX,
  XFORM_SCALE_MIN,
  STAR_CLIP,
  filterOf,
  fontCss,
  textTransform,
  NO_STRETCH,
  STRETCH_MIN,
  STRETCH_MAX,
  SPACE_MAX,
  type Stretch,
  outlineColorOf,
  type Adjust,
  type Border,
  type FilterId,
  type Frame,
  type Slot,
  type TextItem,
  type Xform,
} from "@/lib/editor";

// 구도선 켜짐/꺼짐. 처음 읽을 때만 저장된 값을 가져오고 그 뒤로는 메모리 값을 쓴다.
let guidePref: boolean | null = null;
const guideListeners = new Set<() => void>();
function readGuide(): boolean {
  if (guidePref === null) {
    try {
      guidePref = localStorage.getItem("ac-guide") !== "off";
    } catch {
      guidePref = true;
    }
  }
  return guidePref;
}
function subscribeGuide(cb: () => void) {
  guideListeners.add(cb);
  return () => {
    guideListeners.delete(cb);
  };
}
function setGuide(on: boolean) {
  guidePref = on;
  try {
    localStorage.setItem("ac-guide", on ? "on" : "off");
  } catch {
    // 저장이 막힌 브라우저에서는 이번 방문 동안만 기억한다.
  }
  guideListeners.forEach((f) => f());
}

// 작은 사진을 자르는 비율(너비/높이)
const CROP_RATIOS = [
  { label: "3:4", aspect: 3 / 4 },
  { label: "1:1", aspect: 1 },
  { label: "4:3", aspect: 4 / 3 },
  { label: "9:16", aspect: 9 / 16 },
] as const;

const SLOT_LABEL: Record<Slot, string> = { big: "큰 사진", small: "작은 사진" };
// 촬영 순서대로 배치한다: 첫 번째로 찍은 사진은 큰 사진, 두 번째로 찍은 사진은 작은 사진.
const SHOT_LABEL: Record<Slot, string> = { big: "첫 번째", small: "두 번째" };

const TEXT_COLORS = ["#ffffff", "#000000", "#ec4899", "#facc15", "#38bdf8"];

// 작은 사진 프레임의 바깥 모양. border가 켜져 있으면 테두리 색 바탕에 두께만큼 안쪽으로 들어간다.
function shapeStyle(frame: Frame, border: Border): React.CSSProperties {
  if (border.on) {
    const t = border.thickness;
    const base = { background: border.color, padding: `${t}cqw` };
    switch (frame) {
      case "rounded":
        return { ...base, borderRadius: "0.75rem" };
      case "circle":
        return { ...base, borderRadius: "50%" };
      case "heart":
        return { ...base, clipPath: "url(#dual-heart)" };
      case "star":
        return { ...base, clipPath: STAR_CLIP };
      case "polaroid":
        return { background: border.color, padding: `${t}cqw ${t}cqw ${(t * 22) / 6}cqw` };
      default:
        return base;
    }
  }
  // 띠지가 꺼져 있으면 테두리가 없다(폴라로이드는 흰 띠가 프레임 모양 자체다).
  switch (frame) {
    case "rounded":
      return { borderRadius: "0.75rem" };
    case "square":
      return {};
    case "circle":
      return { borderRadius: "50%" };
    case "heart":
      return { clipPath: "url(#dual-heart)" };
    case "star":
      return { clipPath: STAR_CLIP };
    case "polaroid":
      return { background: "white", padding: "6% 6% 22%" };
  }
}

// 테두리 안쪽(사진이 들어가는 칸)의 모양. 바깥과 같은 모양으로 잘라야 테두리가 둘러싼 것처럼 보인다.
function innerShapeStyle(frame: Frame, border: Border): React.CSSProperties {
  if (!border.on) return {};
  switch (frame) {
    case "rounded":
      return { borderRadius: `max(0px, calc(0.75rem - ${border.thickness}cqw))` };
    case "circle":
      return { borderRadius: "50%" };
    case "heart":
      return { clipPath: "url(#dual-heart)" };
    case "star":
      return { clipPath: STAR_CLIP };
    default:
      return {};
  }
}

const MAX_TEXT_LENGTH = 120;

// 늘인 상자(화면에 보이는 것) ↔ 늘이기 전 상자. 가운데는 같다.
type Rect = { left: number; top: number; width: number; height: number };
const unstretchedBox = (r: Rect, s: Stretch): Rect => ({
  left: r.left + (r.width - r.width / s.x) / 2,
  top: r.top + (r.height - r.height / s.y) / 2,
  width: r.width / s.x,
  height: r.height / s.y,
});
const stretchedPoint = (r: Rect, s: Stretch) => (p: Pt): Pt => ({
  x: r.left + r.width / 2 + (p.x - (r.left + r.width / 2)) * s.x,
  y: r.top + r.height / 2 + (p.y - (r.top + r.height / 2)) * s.y,
});

// 편집 영역: 사진 틀(잘라내기 영역)은 고정되어 있고, RING이 0보다 크면 둘레에 그만큼의 빈 테두리가 보인다.
// 스크롤(밀기·휠)하면 틀은 그대로이고 사진이 틀 아래에서 움직인다. 틀 밖으로 잘린 부분은 테두리 쪽에 흐리게 보인다.
const RING = 0; // 시안처럼 사진이 화면 폭에 꽉 차게 보인다(빈 테두리 없음)
const STAGE_PCT = 100 / (1 + 2 * RING); // 보이는 편집 영역 대비 사진 틀의 크기(%)
const STAGE_OFFSET_PCT = (RING / (1 + 2 * RING)) * 100; // 사진 틀의 왼쪽·위 위치(%)

// 편집 도구. 사진 아래 가로 줄에 아이콘과 이름으로 둔다(맨 앞이 T). 저장·게시는 위쪽 "게시" 버튼으로 들어간다.
// 텍스트(T)는 패널이 아니라 사진 위에서 바로 입력하는 모드를 연다. 나머지는 아래에 패널이 열린다.
const TOOLS = [
  { id: "text", label: "텍스트", Icon: TextIcon },
  { id: "sticker", label: "스티커", Icon: StickerIcon },
  { id: "draw", label: "그리기", Icon: PenIcon },
  { id: "match", label: "색감 매칭", Icon: MatchIcon },
  { id: "filter", label: "필터", Icon: FilterIcon },
  { id: "adjust", label: "보정", Icon: AdjustIcon },
  { id: "layout", label: "테두리", Icon: FrameIcon },
  { id: "size", label: "크기 조절", Icon: ResizeIcon },
  { id: "crop", label: "사진 자르기", Icon: CropIcon },
] as const;

type TabId = "match" | "draw" | "sticker" | "filter" | "adjust" | "layout" | "size" | "crop" | "save";

// 손가락 탭·쓸기의 시간 간격을 잴 때 쓴다. 터치 이벤트 안에서만 부른다.
const nowMs = () => Date.now();

// half가 있으면 주고받기의 내 반쪽을 찍는 카메라만 쓴다. 같은 카메라 화면에서 전면 카메라로 직접 셔터를 누르고,
// 저장될 영역과 가이드가 더해진다.
export type HalfCamera = {
  header: React.ReactNode; // 받는 친구·내 컷 위치
  overlay: React.ReactNode; // 미리보기 위의 가이드(저장되지 않는다)
  footer: React.ReactNode; // 셔터 옆(포즈 선택)
  onShot: (dataUrl: string) => void;
};

// decorate가 있으면 이미 있는 사진 한 장을 꾸민다(촬영 없이 편집 화면부터). 원본은 바꾸지 않고 편집본을 따로 만든다.
export type Decorate = {
  src: string; // data URL
  ratio: number; // 너비/높이
  takenAt: string | null; // 원본의 촬영 시각(게시물이 이어받는다)
  onBack: () => void;
  onPosted: () => void;
};

// target이 있으면 친구에게 보낼 사진을 찍는다. 촬영·편집은 같고, 마지막 단계만 "게시" 대신 "보내기"다.

export default function DualShot({ half, decorate, target }: { half?: HalfCamera; decorate?: Decorate; target?: SendTarget }) {
  const router = useRouter();
  const [shotAt, setShotAt] = useState<string | null>(null); // 첫 번째 사진을 찍은 시각
  const [photos, setPhotos] = useState<Record<Slot, string | null>>({
    big: decorate?.src ?? null,
    small: null,
  });
  // 편집 화면의 사진 틀 비율(너비/높이). 촬영은 3:4이고, 꾸미기는 원본 비율을 따라간다(너무 길쭉하면 9:16~16:9로 자른다).
  const stageAspect = decorate ? Math.min(Math.max(decorate.ratio, 9 / 16), 16 / 9) : 3 / 4;
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [selectedSticker, setSelectedSticker] = useState<number | null>(null);
  const [stickerKind, setStickerKind] = useState<StickerKind>("pixel");
  const nextStickerId = useRef(1);
  // 구름 사진: 사진을 고르는 중(새 구름이면 "new", 교체면 구름 id), 안쪽 사진 위치를 조정 중인 구름
  const [picking, setPicking] = useState<"new" | number | null>(null);
  const [adjustingCloud, setAdjustingCloud] = useState<number | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // 스티커를 고르면(붙이면) 색·크기 조절이 보이도록 패널을 맨 위로 올린다.
  useEffect(() => {
    if (selectedSticker !== null) panelRef.current?.scrollTo({ top: 0 });
  }, [selectedSticker]);
  const [cutting, setCutting] = useState(false); // 사진 추가하기 창
  // 사진 비율 변형(자유 조절)과 위 여백. 사진 층에만 적용되고 글자·스티커는 그대로다.
  const [stretch, setStretch] = useState<Record<Slot, Stretch>>({ big: NO_STRETCH, small: NO_STRETCH });
  const [freeSize, setFreeSize] = useState(false);
  const [space, setSpace] = useState(0);
  // 그리기: 획 목록(되돌린 획은 redo에), 펜마다 따로 둔 설정, 그리는 동안의 화면 확대
  const [drawing, setDrawing] = useState<{ strokes: Stroke[]; redo: Stroke[] }>({ strokes: [], redo: [] });
  const [pen, setPen] = useState<PenKind | "eraser" | "soften">("ballpoint");
  const [soften, setSoften] = useState(DEFAULT_SOFTEN);
  const [pens, setPens] = useState<Record<PenKind, PenSetting>>(DEFAULT_PENS);
  const [eraser, setEraser] = useState(DEFAULT_ERASER);
  const [zoomView, setZoomView] = useState<Zoom>(NO_ZOOM);
  const [fisheye, setFisheye] = useState<Fisheye>(NO_FISHEYE);
  // 지금 찍을 차례: 큰 사진이 비어 있으면 큰 사진, 아니면 작은 사진이다(다시 찍을 때도 같다).
  const slot: Slot = photos.big ? "small" : "big";
  // 개인정보 점검: 점검 중인지, 모자이크 전 원본
  const [checking, setChecking] = useState(false);
  // 각 사진을 어느 카메라로 찍었는지. 개인정보 점검에서 전면 사진(본인)의 얼굴은 제외하는 데 쓴다.
  const [facings, setFacings] = useState<Record<Slot, Facing>>({ big: "environment", small: "user" });
  const [originals, setOriginals] = useState<Record<Slot, string> | null>(null);
  // AI 색감 매칭 결과: 보정 전·후 사진과 분석 내용. on이 true이면 보정 후 사진을 쓴다.
  const [match, setMatch] = useState<{ report: MatchReport; before: Record<Slot, string>; after: Record<Slot, string>; on: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cameraErr, setCameraErr] = useState<CameraProblem | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const inApp = useSyncExternalStore(() => () => undefined, isInAppBrowser, () => false);
  const [frame] = useState<Frame>("rounded");
  const [border, setBorder] = useState<Border>(DEFAULT_BORDER);
  const [adjust, setAdjust] = useState<Record<Slot, Adjust>>({
    big: NO_ADJUST,
    small: NO_ADJUST,
  });
  const [filters, setFilters] = useState<Record<Slot, FilterId>>({
    big: "none",
    small: "none",
  });
  const [textures, setTextures] = useState<Record<Slot, TextureId[]>>({
    big: [],
    small: [],
  });
  const [xform, setXform] = useState<Record<Slot, Xform>>({ big: NO_XFORM, small: NO_XFORM });
  // 찍은 원본 사진의 가로/세로(틀 밖으로 잘린 부분이 얼마나 되는지 정한다).
  const [ratio, setRatio] = useState<Record<Slot, number>>({ big: decorate?.ratio ?? 3 / 4, small: 3 / 4 });
  const [texts, setTexts] = useState<TextItem[]>([]);
  const [selectedText, setSelectedText] = useState<number | null>(null);
  const [editingText, setEditingText] = useState<number | null>(null);
  const [tab, setTab] = useState<TabId | null>(decorate ? "sticker" : null);
  // 마지막 게시 화면에 올릴 이미지(편집을 마친 결과). 있으면 게시 화면이 편집 화면 위에 뜬다.
  const [postBlob, setPostBlob] = useState<Blob | null>(null);
  const [preparingPost, setPreparingPost] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const photoWrapRef = useRef<HTMLDivElement>(null);
  const [photoShift, setPhotoShift] = useState(0);
  const nextTextId = useRef(1);
  const [format, setFormat] = useState<"jpg" | "png">("jpg");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editSlot, setEditSlot] = useState<Slot>("big");
  const [smallSize, setSmallSize] = useState(32); // 큰 사진 너비 대비 %
  const [smallAspect, setSmallAspect] = useState(3 / 4); // 작은 사진 프레임의 너비/높이(모서리를 끌어 자유롭게 바뀐다)
  const [smallPos, setSmallPos] = useState({ x: 6, y: 6 }); // 왼쪽·위 기준 %

  // 광각 지원 여부: 카메라 방향별로 처음 켤 때 한 번 알아낸다(undefined = 아직 모름, null = 지원 안 함).
  const [wideMap, setWideMap] = useState<Partial<Record<Facing, WideSupport | null>>>({});
  // 방향별 배율(0.5~2). 기본은 1배.
  const [zoomMap, setZoomMap] = useState<Partial<Record<Facing, number>>>({});

  // 3×3 구도선(기본 켜짐). 켜짐/꺼짐은 메모리의 값이 기준이라 누르는 즉시 화면과 버튼이 함께 바뀐다.
  // 브라우저 저장소는 다음에 열 때 기억하려고만 쓰고, 저장이 막혀 있어도 토글은 동작한다.
  const guideOn = useSyncExternalStore(subscribeGuide, readGuide, () => true);
  function toggleGuide() {
    setGuide(!guideOn);
  }

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // 지금 미리보기에 붙어 있는 카메라가 어느 사진용인지. 카메라를 바꾸는 중에는 null이다.
  const liveSlotRef = useRef<Slot | null>(null);
  // 전면 사진을 찍으면 3초 뒤 후면 사진이 자동으로 찍힌다. left는 남은 초(0이면 촬영 중).
  const [auto, setAuto] = useState<{ slot: Slot; left: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  // 모바일(터치 기기)은 찍을 때마다 전면·후면을 바꿀 수 있다. PC는 전면 카메라만 쓴다(기획서 4장).
  const isMobile = useSyncExternalStore(
    () => () => {},
    () => window.matchMedia("(pointer: coarse)").matches,
    () => false,
  );

  // 다음에 찍을 카메라. 고르기 전에는 첫 사진 후면, 두 번째 사진 전면이다.
  const [facingPick, setFacingPick] = useState<"user" | "environment" | null>(null);
  const facing: "user" | "environment" =
    isMobile && !half // 주고받기 반쪽은 전면 카메라만 쓴다(셀카)
      ? (facingPick ?? (slot === "big" ? "environment" : "user"))
      : "user";

  function toggleFacing() {
    setAuto(null);
    setFacingPick(facing === "user" ? "environment" : "user");
  }

  const bothTaken = photos.big && photos.small;
  // 두 장을 다 찍으면 먼저 확인 화면을 보여 준다. "꾸미기"를 눌러야 편집 화면으로 간다.
  const [confirmed, setConfirmed] = useState(false);
  const editing = Boolean(decorate) || (Boolean(bothTaken) && confirmed);
  // 편집 중에는 하단 메뉴를 숨긴다. 화면을 벗어나면 다시 보인다.
  useEffect(() => {
    if (!editing) return;
    const html = document.documentElement;
    html.setAttribute("data-hide-nav", "");
    const unlock = lockPageScroll();
    return () => {
      html.removeAttribute("data-hide-nav");
      unlock();
    };
  }, [editing]);
  const aspect = smallAspect;

  const wide = wideMap[facing] ?? null;
  const zoom = zoomMap[facing] ?? 1;
  const wideLens = usesWideLens(wide, zoom);
  const digital = digitalZoomOf(wide, zoom);
  // 플래시. 후면은 기기의 torch(손전등)를 켜고 끄고, 전면은 찍는 순간 화면을 흰색으로 밝힌다(스크린 플래시).
  const [flashOn, setFlashOn] = useState(false);
  const [torchOk, setTorchOk] = useState(false);
  const [screenFlash, setScreenFlash] = useState(false);
  const zoomRef = useRef(zoom);
  useEffect(() => {
    zoomRef.current = zoom;
  });

  // 서버에서 그릴 때는 모바일인지 알 수 없어서 PC로 보고 시작한다. 브라우저에 붙은 뒤에 켜야, 처음에 엉뚱한 카메라를 한 번 요청했다가
  // 곧바로 다시 요청하는 일(권한 안내가 두 번 뜨는 원인)이 없다.
  const mounted = useMounted();

  useEffect(() => {
    if (bothTaken || decorate || !mounted) return;
    let cancelled = false;
    const videoEl = videoRef.current;
    let detachEnded: (() => void) | null = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());

    (async () => {
      const known = wideMap[facing];
      const stream = await openCamera(facing, wideLens && known?.kind === "lens" ? known.wideDeviceId : undefined);
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      // 처음 켠 방향이면 광각을 지원하는지 알아낸다(권한을 받은 뒤라야 렌즈 이름이 보인다).
      // 광각·줌은 덤이라서, 알아내다 실패해도 오류 없이 기본 카메라로 쓴다.
      let support = known;
      try {
        if (support === undefined) {
          support = await detectWide(stream, facing);
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          setWideMap((m) => ({ ...m, [facing]: support }));
        }
        if (support?.kind === "zoom") await applyZoom(stream, Math.min(Math.max(zoomRef.current, support.min), support.max));
      } catch {
        support = null;
        setWideMap((m) => ({ ...m, [facing]: null }));
      }
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      // 켜진 뒤에 카메라가 저절로 꺼지면(권한을 끔·다른 앱이 가져감) 안내를 보여 준다. 우리가 직접 멈춘 경우에는 이 이벤트가 오지 않는다.
      const track = stream.getVideoTracks()[0];
      if (track) {
        const onEnded = () => {
          if (!cancelled) void endedProblem().then((p) => !cancelled && setCameraErr(p));
        };
        track.addEventListener("ended", onEnded);
        detachEnded = () => track.removeEventListener("ended", onEnded);
      }
      try {
        const caps = stream.getVideoTracks()[0]?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        setTorchOk(facing === "environment" && Boolean(caps?.torch));
      } catch {
        setTorchOk(false);
      }
      setError(null);
      setCameraErr(null);
      if (videoRef.current) videoRef.current.srcObject = stream;
      liveSlotRef.current = slot;
    })().catch((e) => {
      if (!cancelled) setCameraErr(cameraProblem(e));
    });

    // 카메라를 끄거나 화면을 나갈 때 모든 track을 멈추고 미리보기에서도 뗀다. 안 그러면 다음에 켤 때 "카메라 사용 중" 오류가 난다.
    return () => {
      cancelled = true;
      detachEnded?.();
      liveSlotRef.current = null;
      setTorchOk(false);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (videoEl) videoEl.srcObject = null;
    };
    // wideMap은 처음 한 번 읽는 값이라 의존성에 넣지 않는다(넣으면 감지 직후 카메라가 다시 켜진다).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, isMobile, bothTaken, facing, wideLens, retryCount]);

  // 같은 카메라로 다음 사진을 찍을 때(PC)는 카메라를 다시 켜지 않고, 지금 몇 번째 사진용인지만 바꾼다.
  // 카메라 방향이 바뀌어 다시 켜는 중이면 stream이 없으므로 건드리지 않는다(새로 붙을 때 정해진다).
  useEffect(() => {
    if (streamRef.current) liveSlotRef.current = slot;
  }, [slot]);

  // 권한이 거부된 상태에서 사용자가 설정에서 허용하면 자동으로 다시 켠다(새로고침이나 '다시 시도'를 누르지 않아도).
  useEffect(() => {
    if (!cameraErr?.denied) return;
    let off = false;
    let status: PermissionStatus | null = null;
    const onChange = () => {
      if (status?.state === "granted") setRetryCount((n) => n + 1);
    };
    navigator.permissions
      ?.query({ name: "camera" as PermissionName })
      .then((s) => {
        if (off) return;
        status = s;
        s.addEventListener("change", onChange);
      })
      .catch(() => undefined);
    return () => {
      off = true;
      status?.removeEventListener("change", onChange);
    };
  }, [cameraErr]);

  // 연속 줌 방식은 카메라를 다시 켜지 않고 배율만 바꾼다.
  useEffect(() => {
    if (wide?.kind === "zoom" && streamRef.current) void applyZoom(streamRef.current, zoom);
  }, [wide, zoom]);

  // 후면 torch를 켜고 끈다. 지원하지 않거나 실패해도 오류 없이 넘어간다.
  useEffect(() => {
    if (!torchOk) return;
    const track = streamRef.current?.getVideoTracks()[0];
    void track?.applyConstraints({ advanced: [{ torch: flashOn } as MediaTrackConstraintSet] }).catch(() => undefined);
  }, [flashOn, torchOk]);

  function setZoom(v: number) {
    setZoomMap((m) => ({ ...m, [facing]: v }));
  }

  // 전면 카메라는 플래시가 켜져 있으면 화면을 잠깐 흰색으로 밝힌 뒤 찍는다.
  function capture() {
    if (flashOn && facing === "user" && !screenFlash) {
      setScreenFlash(true);
      setTimeout(() => {
        shoot();
        setScreenFlash(false);
      }, 350);
      return;
    }
    shoot();
  }

  function shoot(): boolean {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return false;
    const canvas = document.createElement("canvas");
    // 디지털 줌(렌즈 방식의 1배 이상)은 미리보기와 똑같이 가운데를 확대한 부분만 찍는다.
    const sw = video.videoWidth / digital;
    const sh = video.videoHeight / digital;
    if (half) {
      // 주고받기: 미리보기에 보이는 3:4 영역만, 미리보기처럼 좌우를 뒤집어 저장한다.
      // 그래야 가이드에서 손을 뻗은 쪽이 확인·합성 결과에서도 같은 쪽이다.
      const cw = Math.min(sw, (sh * 3) / 4);
      const ch = (cw * 4) / 3;
      canvas.width = Math.round(cw);
      canvas.height = Math.round(ch);
      const ctx = canvas.getContext("2d");
      ctx?.translate(canvas.width, 0);
      ctx?.scale(-1, 1);
      ctx?.drawImage(video, (video.videoWidth - cw) / 2, (video.videoHeight - ch) / 2, cw, ch, 0, 0, canvas.width, canvas.height);
      half.onShot(canvas.toDataURL("image/jpeg", 0.92)); // 내 한 컷만 찍는다(다른 쪽은 친구의 것이다).
      return true;
    }
    canvas.width = sw;
    canvas.height = sh;
    canvas
      .getContext("2d")
      ?.drawImage(video, (video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2, sw, sh, 0, 0, sw, sh);
    const url = canvas.toDataURL("image/jpeg", 0.92);
    setPhotos((p) => ({ ...p, [slot]: url }));
    if (slot === "big") setShotAt(new Date().toISOString());
    setFacings((f) => ({ ...f, [slot]: facing }));
    setRatio((r) => ({ ...r, [slot]: sw / sh }));
    const other: Slot = slot === "big" ? "small" : "big";
    // 다음 사진은 반대쪽 카메라가 기본이다(바꾸려면 전환 버튼).
    setFacingPick(facing === "user" ? "environment" : "user");
    // 직접 누른 촬영이면 진행 중이던 자동 촬영은 취소한다. 모바일에서 첫 사진을 찍으면(전면이든 후면이든)
    // 두 번째 사진은 반대쪽 카메라로 3초 뒤 자동으로 찍힌다. 마음에 안 들면 첫 사진만 다시 찍을 수 있다.
    setAuto(isMobile && !photos[other] ? { slot: other, left: 3 } : null);
    return true;
  }

  // 자동 촬영은 항상 최신 capture를 불러야 해서 ref에 담아 둔다.
  const captureRef = useRef(capture);
  useEffect(() => {
    captureRef.current = capture;
  });
  useEffect(() => {
    if (!auto) return;
    if (auto.left > 0) {
      const t = setTimeout(() => setAuto({ slot: auto.slot, left: auto.left - 1 }), 1000);
      return () => clearTimeout(t);
    }
    // 시간이 되었다. 후면 카메라가 아직 준비 중이면 잠깐(최대 5초) 기다린다.
    // 이전 카메라의 멈춘 화면을 찍지 않도록 새 카메라가 붙었을 때만 찍는다.
    let tries = 0;
    const t = setInterval(() => {
      const v = videoRef.current;
      if (v && liveSlotRef.current === auto.slot && v.readyState >= 2 && v.videoWidth) {
        clearInterval(t);
        captureRef.current();
      } else if (++tries > 25) {
        clearInterval(t);
        setAuto(null);
        setError("후면 카메라가 준비되지 않아 자동으로 찍지 못했어요. 직접 촬영해 주세요.");
      }
    }, 200);
    return () => clearInterval(t);
  }, [auto]);

  function retake(s: Slot) {
    setPhotos((p) => ({ ...p, [s]: null }));
    setAdjust((a) => ({ ...a, [s]: NO_ADJUST }));
    setFilters((f) => ({ ...f, [s]: "none" }));
    setTextures((t) => ({ ...t, [s]: [] }));
    setXform((x) => ({ ...x, [s]: NO_XFORM }));
    setStretch((v) => ({ ...v, [s]: NO_STRETCH }));
    if (s === "big") {
      setDrawing({ strokes: [], redo: [] });
      setSpace(0);
      setFisheye(NO_FISHEYE);
      setZoomView(NO_ZOOM);
    }
    setRatio((r) => ({ ...r, [s]: 3 / 4 }));
    setFacingPick(null);
    setAuto(null);
    setConfirmed(false); // 다시 찍은 뒤에는 확인 화면부터 다시 본다
    setChecking(false);
    setOriginals(null);
    setMatch(null);
  }

  function swap() {
    setMatch(null);
    setPhotos((p) => ({ big: p.small, small: p.big }));
    setFacings((f) => ({ big: f.small, small: f.big }));
    setAdjust((a) => ({ big: a.small, small: a.big }));
    setFilters((f) => ({ big: f.small, small: f.big }));
    setTextures((t) => ({ big: t.small, small: t.big }));
    // 큰 사진은 움직이거나 모양을 바꿀 수 없으므로, 작은 사진에서 넘어온 사진은 가운데에 두고 비율을 같게 정리한다.
    setXform((x) => ({ big: toZoomOnly(x.small), small: x.big }));
    setStretch((v) => ({ big: v.small, small: v.big }));
    setRatio((r) => ({ big: r.small, small: r.big }));
  }

  // 글자 층을 사진 위에 바로 만들고 입력 상태로 들어간다(모바일에서는 키보드가 열린다).
  function addText(init: Partial<TextItem> = {}) {
    const id = nextTextId.current++;
    setTexts((t) => [
      ...t,
      {
        id,
        text: "",
        x: 34,
        y: 44,
        size: 9,
        color: "#ffffff",
        weight: 700,
        scaleX: 100,
        scaleY: 100,
        font: "default",
        outline: false,
        outlineColor: "#000000",
        rotate: 0,
        ...init,
      },
    ]);
    setSelectedText(id);
    setEditingText(id);
  }

  function updateText(id: number, patch: Partial<TextItem>) {
    setTexts((t) => t.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }

  // 지금 화면의 편집 결과를 이미지 파일(Blob)로 만든다.
  async function renderBlob(type: "image/jpeg" | "image/png"): Promise<Blob> {
    const stage = stageRef.current;
    if (!stage || !photos.big || (!decorate && !photos.small)) throw new Error("사진이 필요해요.");
    const canvas = await renderDualShot({
      photos: { big: photos.big, small: photos.small },
      height: Math.round(EXPORT_WIDTH / stageAspect),
      stickers,
      stretch,
      space,
      strokes: drawing.strokes,
      fisheye,
      adjust,
      filters,
      textures,
      xform,
      frame,
      border,
      smallSize,
      smallAspect,
      smallPos,
      texts,
      stageWidthPx: stage.getBoundingClientRect().width,
    });
    return canvasToBlob(canvas, type);
  }

  // 어안 미리보기: 사진 층만 작게 그린다. 값이 바뀌면 다시 그린다.
  async function renderPhotoLayer(): Promise<HTMLCanvasElement> {
    const stage = stageRef.current;
    if (!stage || !photos.big) throw new Error("사진이 필요해요.");
    const width = 540;
    return renderDualShot({
      photos: { big: photos.big, small: photos.small },
      width,
      height: Math.round(width / stageAspect),
      stickers: [],
      texts: [],
      strokes: [],
      fisheye,
      stretch,
      space,
      adjust,
      filters,
      textures,
      xform,
      frame,
      border: decorate ? { ...border, on: false } : border,
      smallSize,
      smallAspect,
      smallPos,
      stageWidthPx: stage.offsetWidth,
    });
  }
  const fisheyeVersion = fisheye.on ? JSON.stringify([fisheye, stretch, space, adjust, filters, xform, border, smallSize, smallAspect, smallPos, photos.big?.length, photos.small?.length]) : "";

  async function saveEdited() {
    if (!photos.big) return;
    setSaving(true);
    setSaveError(null);
    try {
      const blob = await renderBlob(format === "png" ? "image/png" : "image/jpeg");
      await saveFile(blob, `${timestampName()}.${format}`);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }

  async function saveOriginals() {
    const src = originals ?? photos; // 개인정보를 가리기 전의 원본
    if (!src.big || !src.small) return;
    setSaveError(null);
    try {
      const name = timestampName();
      const [big, small] = await Promise.all([
        fetch(src.big).then((r) => r.blob()),
        fetch(src.small).then((r) => r.blob()),
      ]);
      // 공유 시트는 파일 두 장을 한 번에 넘기고, 다운로드는 막히지 않게 간격을 둔다.
      const files = [
        new File([big], `${name}-original-big.jpg`, { type: big.type || "image/jpeg" }),
        new File([small], `${name}-original-small.jpg`, { type: small.type || "image/jpeg" }),
      ];
      if (navigator.canShare?.({ files })) {
        try {
          await navigator.share({ files });
          return;
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") return;
        }
      }
      await saveFile(big, files[0].name);
      await new Promise((r) => setTimeout(r, 400));
      await saveFile(small, files[1].name);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "저장하지 못했습니다.");
    }
  }

  // 글자 입력을 끝낸다(완료 버튼, 입력창에서 벗어남). 키보드가 닫히고 어두운 막이 사라지며, 글자는 사진에 남는다. 비어 있으면 지운다.
  const textControlsRef = useRef<HTMLDivElement>(null);
  function finishEditing() {
    const id = editingText;
    if (id === null) return;
    const t = texts.find((x) => x.id === id);
    (document.activeElement as HTMLElement | null)?.blur?.();
    setEditingText(null);
    if (t && !t.text.trim()) removeText(id);
  }
  // 조절 줄을 눌러도 입력창의 포커스(키보드)가 그대로 남도록 다시 입력창으로 돌려놓는다.
  function refocusText() {
    stageRef.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="텍스트 직접 수정"]')?.focus({ preventScroll: true });
  }
  const visualViewportKey = useSyncExternalStore(subscribeVisualViewport, readVisualViewport, () => "");
  // 키보드가 올라와도 사진의 크기는 바꾸지 않는다(편집 화면 높이는 그대로 100dvh). 대신 화면(보이는 영역)이 위로 밀려 올라가면
  // 편집 화면이 그 위치를 따라가고(vvTop), 조절 줄은 보이는 영역의 맨 아래(키보드 바로 위)에 붙인다(vvHeight).
  const [vvTop, vvHeight] = visualViewportKey ? visualViewportKey.split("|").map(Number) : [0, 0];
  const keyboardOn = editingText !== null && vvHeight > 0;
  const rootStyle: React.CSSProperties = { top: keyboardOn ? vvTop : 0 };
  async function openPost() {
    if (preparingPost) return;
    setTab(null);
    setPreparingPost(true);
    setSaveError(null);
    try {
      setPostBlob(await renderBlob("image/jpeg"));
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "사진을 만들지 못했습니다.");
      setTab("save");
    } finally {
      setPreparingPost(false);
    }
  }
  // 글자를 입력하다 키보드가 그 글자를 가리면 사진 전체를 위로 올린다. 크기는 그대로이고 글자의 사진 위 위치도 그대로이다.
  // (올라간 정도와 상관없이 재도록, 같은 사진 상자 기준의 차이로 계산한다.)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const wrap = photoWrapRef.current;
    const el = editingText === null ? null : stageRef.current?.querySelector<HTMLElement>(`[data-text-id="${editingText}"]`);
    if (!wrap || !el || !keyboardOn) {
      setPhotoShift((p) => (p ? 0 : p));
      return;
    }
    const w = wrap.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const top0 = wrap.offsetTop + (r.top - w.top);
    const bottom0 = wrap.offsetTop + (r.bottom - w.top);
    const limit = vvHeight - (textControlsRef.current?.offsetHeight ?? 0) - 8;
    let next = Math.min(0, limit - bottom0); // 글자 아래 끝이 조절 줄 위에 오도록
    next = Math.min(0, Math.max(next, 64 + 8 - top0)); // 그래도 글자 위 끝은 머리글 아래에 둔다
    next = Math.round(next);
    setPhotoShift((p) => (Math.abs(p - next) < 0.5 ? p : next));
  });
  const editingItem = editingText === null ? null : (texts.find((x) => x.id === editingText) ?? null);

  function removeText(id: number) {
    setTexts((t) => t.filter((x) => x.id !== id));
    setSelectedText(null);
    setEditingText((cur) => (cur === id ? null : cur));
  }

  // ── 글자를 직접 편집 (인스타그램 스토리처럼) ──
  // 글자를 한 번 누르면 그 자리에서 바로 고친다. 누른 채 끌면 옮기고, 두 손가락으로 벌리거나 오므리면 크기가 바뀐다.
  // 선택된 글자의 오른쪽 아래 손잡이를 끌어도 크기가 바뀐다(마우스용). 손짓은 모두 스테이지에서 한꺼번에 처리한다.
  type TextGesture = {
    id: number;
    mode: "drag";
    moved: boolean; // 끌거나 크기를 바꿨으면 탭(고치기)으로 보지 않는다
    start: Pt;
    item0: { x: number; y: number; size: number };
  };
  const textPtrs = useRef(new Map<number, Pt>());
  const textGesture = useRef<TextGesture | null>(null);
  // 글자를 가볍게 눌렀을 때 고칠 글자. 손가락을 뗀 뒤 이어서 오는 click에서 편집을 시작한다.
  // (뗀 순간 바로 열면, 터치 뒤에 따라오는 마우스 이벤트가 입력창의 포커스를 빼앗고 모바일에서는 키보드가 열리지 않는다.)
  const pendingEdit = useRef<{ id: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  function clearPendingEdit() {
    if (pendingEdit.current) clearTimeout(pendingEdit.current.timer);
    pendingEdit.current = null;
  }
  // 한 번 탭하면 선택만 되고(손잡이가 나타난다), 같은 글자를 0.35초 안에 한 번 더 탭하면 그 자리에서 고친다.
  const lastTap = useRef<{ id: number; time: number } | null>(null);
  function onStageClick() {
    const p = pendingEdit.current;
    if (!p) return;
    clearPendingEdit();
    const now = nowMs();
    if (lastTap.current && lastTap.current.id === p.id && now - lastTap.current.time < 350) {
      lastTap.current = null;
      setEditingText(p.id);
    } else {
      lastTap.current = { id: p.id, time: now };
    }
  }
  const clampSize = (n: number) => Math.min(Math.max(n, TEXT_SIZE_MIN), TEXT_SIZE_MAX);

  function startTextDown(e: React.PointerEvent<HTMLDivElement>, id: number) {
    const stage = stageRef.current;
    const item = texts.find((x) => x.id === id);
    if (!stage || !item) return;
    setSelectedText(id);
    stage.setPointerCapture(e.pointerId);
    textPtrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    textGesture.current = {
      id,
      mode: "drag",
      moved: false,
      start: { x: e.clientX, y: e.clientY },
      item0: { x: item.x, y: item.y, size: item.size },
    };
  }

  function moveText(e: React.PointerEvent<HTMLDivElement>) {
    const stage = stageRef.current;
    const g = textGesture.current;
    if (!stage || !g) return;
    textPtrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...textPtrs.current.values()];
    if (pts.length !== 1) return;
    if (Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) >= 6) g.moved = true;
    if (!g.moved) return;
    const rect = stage.getBoundingClientRect();
    updateText(g.id, {
      x: Math.min(Math.max(0, g.item0.x + ((e.clientX - g.start.x) / rect.width) * 100), 95),
      y: Math.min(Math.max(0, g.item0.y + ((e.clientY - g.start.y) / rect.height) * 100), 95),
    });
  }

  function upText(e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) {
    textPtrs.current.delete(e.pointerId);
    const g = textGesture.current;
    if (!g) return;
    const rest = [...textPtrs.current.values()];
    if (rest.length > 0) {
      // 손가락 하나를 떼면 남은 손가락으로 이어서 옮긴다(글자가 튀지 않게 기준을 다시 잡는다).
      const item = texts.find((x) => x.id === g.id);
      if (item) g.item0 = { x: item.x, y: item.y, size: item.size };
      g.mode = "drag";
      g.moved = true;
      g.start = rest[0];
      return;
    }
    textGesture.current = null;
    if (!g.moved && !cancelled) {
      clearPendingEdit();
      pendingEdit.current = { id: g.id, timer: setTimeout(clearPendingEdit, 800) };
    }
  }

  // 선택된 글자의 왼쪽·오른쪽·위·아래 손잡이를 끌면 글자 모양을 가로 또는 세로로만 늘이고 줄인다(서로 따로 조절된다).
  // 반대쪽 변은 그대로 두고, 끈 변만 손가락을 따라간다. 늘이고 줄인 값은 글자에 저장되어 다시 열어도 유지된다.
  function startTextSide(e: React.PointerEvent<HTMLButtonElement>, side: "left" | "right" | "top" | "bottom") {
    e.stopPropagation();
    e.preventDefault();
    const id = selectedText;
    const item = texts.find((x) => x.id === id);
    const stage = stageRef.current;
    const el = id === null ? null : stage?.querySelector<HTMLElement>(`[data-text-id="${id}"]`);
    if (id === null || !item || !stage || !el) return;
    const r = el.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const horizontal = side === "left" || side === "right";
    const base = horizontal ? item.scaleX : item.scaleY;
    const len0 = Math.max(horizontal ? r.width : r.height, 8);
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const d = horizontal ? ev.clientX - x0 : ev.clientY - y0;
      const sign = side === "right" || side === "bottom" ? 1 : -1;
      const next = Math.min(Math.max((base * (len0 + sign * d)) / len0, TEXT_SCALE_MIN), TEXT_SCALE_MAX);
      const len = (len0 * next) / base; // 한계에 걸린 뒤의 실제 길이
      const patch: Partial<TextItem> = horizontal ? { scaleX: next } : { scaleY: next };
      // 왼쪽·위 손잡이는 그 변이 손가락을 따라가므로 글자의 기준 위치도 같이 옮긴다.
      if (side === "left") patch.x = item.x + ((len0 - len) / sr.width) * 100;
      if (side === "top") patch.y = item.y + ((len0 - len) / sr.height) * 100;
      updateText(id, patch);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }

  // 선택된 글자 오른쪽 아래 손잡이를 끌어 크기를 바꾼다. 글자의 왼쪽 위 모서리를 기준으로 멀어지면 커지고 가까워지면 작아진다.
  function startTextResize(e: React.PointerEvent<HTMLButtonElement>) {
    e.stopPropagation();
    e.preventDefault();
    const id = selectedText;
    const item = texts.find((x) => x.id === id);
    const el = id === null ? null : stageRef.current?.querySelector<HTMLElement>(`[data-text-id="${id}"]`);
    if (id === null || !item || !el) return;
    const r = el.getBoundingClientRect();
    const d0 = Math.max(10, Math.hypot(e.clientX - r.left, e.clientY - r.top));
    const size0 = item.size;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const d = Math.hypot(ev.clientX - r.left, ev.clientY - r.top);
      updateText(id, { size: clampSize((size0 * d) / d0) });
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }


  // ── 사진을 손가락으로 직접 편집 ──
  // 선택 후 편집: 선택되지 않은 사진을 처음 만지면 선택만 되고, 이미 선택된 사진(조절점이 붙어 있는 사진)에서만 아래 조작이 된다.
  // 한 손가락: 사진을 끌어 옮긴다(겹치기의 작은 사진은 프레임 자체를 옮긴다). 같은 사진을 빠르게 두 번 탭하면 큰/작은 사진의 위치와 크기가 서로 바뀐다.
  // 두 손가락: 벌리고 오므리면 확대·축소. 작은 사진은 손가락 사이를 가로로 벌리면 가로 길이만, 세로로 벌리면 세로 길이만 바뀌고,
  //            큰 사진은 가운데에 고정되어 움직이지 않고, 어느 쪽으로 벌려도 가로·세로 비율을 유지한 채 확대·축소만 된다.
  //            손가락 사이 지점이 제자리에 머물도록 이동도 함께 계산한다.
  type Gesture = {
    target: Slot;
    mode: "frame" | "content" | "select"; // select: 선택만 하는 터치(편집하지 않는다)
    moved: boolean;
    start: Pt;
    origin: { x: number; y: number }; // 시작할 때 작은 사진 프레임 위치
    base: { pts: Pt[]; xf: Xform; rect: DOMRect; cover: Cover; zoomOnly: boolean } | null;
  };
  const pointers = useRef(new Map<number, Pt>());
  const gesture = useRef<Gesture | null>(null);
  const photoTap = useRef<{ time: number; x: number; y: number; target: Slot } | null>(null);
  // 늘인 사진 위의 손짓은 늘이기 전 좌표로 바꿔 계산한다.
  function unstretch(slot: Slot, r: { left: number; top: number; width: number; height: number }) {
    const s = stretch[slot];
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const rect = { left: cx - r.width / s.x / 2, top: cy - r.height / s.y / 2, width: r.width / s.x, height: r.height / s.y };
    return { rect, point: (p: Pt): Pt => ({ x: cx + (p.x - cx) / s.x, y: cy + (p.y - cy) / s.y }) };
  }
  function captureBase(g: Gesture) {
    const el = stageRef.current?.querySelector<HTMLElement>(`[data-photo-box="${g.target}"]`);
    if (!el) return null;
    const u = unstretch(g.target, el.getBoundingClientRect());
    const rect = u.rect as DOMRect;
    return {
      pts: [...pointers.current.values()].slice(0, 2).map(u.point),
      xf: xform[g.target],
      rect,
      cover: coverOf(rect, ratio[g.target]),
      zoomOnly: g.target === "big", // 큰 사진은 손가락으로는 비율을 유지한 확대·축소만 된다(이동은 스크롤로 한다)
    };
  }

  // ── 필터 넘기기 ──
  // 큰 사진의 빈 곳(글자·작은 사진·손잡이가 아닌 곳)을 한 손가락으로 좌우로 쓸면 필터가 바뀐다. 손가락을 떼는 순간 바로 적용된다.
  // 왼쪽으로 쓸면 다음 필터, 오른쪽으로 쓸면 이전 필터이고, 목록의 맨 앞은 "원본"이라 끝까지 가면 다시 처음으로 돌아온다.
  // 글자를 입력하는 중이거나 글자가 선택되어 있으면(글자를 만지는 중이면) 동작하지 않는다.
  // 필터는 사진 전체의 분위기라서 큰 사진과 작은 사진에 같이 적용한다(사진마다 따로 고르려면 필터 도구를 쓴다).
  const swipe = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const [filterToast, setFilterToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );
  function cycleFilter(dir: 1 | -1) {
    const i = Math.max(0, FILTERS.findIndex((f) => f.id === filters.big));
    const next = FILTERS[(i + dir + FILTERS.length) % FILTERS.length];
    setFilters({ big: next.id, small: next.id });
    setFilterToast(next.label);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setFilterToast(null), 900);
  }

  // ── 스티커 손짓 ──
  // 한 손가락: 옮기기만. 크기·방향은 모서리 조절점과 슬라이더로 바꾼다. 스티커를 만지는 동안에는 사진이 움직이지 않는다.
  type StickerGesture = { id: number; start: Pt; item: Sticker };
  const stickerPtrs = useRef(new Map<number, Pt>());
  const stickerGesture = useRef<StickerGesture | null>(null);
  const clampStickerSize = (n: number) => Math.min(Math.max(n, STICKER_SIZE_MIN), STICKER_SIZE_MAX);
  const updateSticker = (id: number, patch: Partial<Sticker>) => setStickers((all) => all.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const removeSticker = (id: number) => {
    setStickers((all) => all.filter((s) => s.id !== id));
    setSelectedSticker(null);
  };
  function addSticker(art: string) {
    if (isCloud(art)) {
      setPicking("new"); // 사진을 고른 뒤에 구름을 올린다
      return;
    }
    setAdjustingCloud(null);
    const id = nextStickerId.current++;
    setStickers((all) => [...all, newSticker(id, art, all.length)]);
    setSelectedSticker(id);
    setSelectedText(null);
  }
  function addCutout(cutout: Cutout) {
    const id = nextStickerId.current++;
    // 여러 개를 붙여도 겹치지 않게 조금씩 비켜 놓는다.
    const off = (stickers.filter((s) => s.cutout).length % 5) * 6;
    setStickers((all) => [...all, { id, art: "cutout", x: 45 + off, y: 55 + off, size: 45, rotate: 0, color: "#ffffff", cutout }]);
    setSelectedSticker(id);
    setSelectedText(null);
    setAdjustingCloud(null);
    setCutting(false);
  }
  async function restyleCutout(st: Sticker, outline: boolean, shadow: boolean) {
    if (!st.cutout) return;
    try {
      updateSticker(st.id, { cutout: await styleCutout(st.cutout, outline, shadow) });
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "스티커를 바꾸지 못했어요.");
    }
  }
  function placeCloudPhoto(p: { src: string; ratio: number }) {
    const photo = { src: p.src, ratio: p.ratio, x: 0, y: 0, zoom: 1 };
    if (picking === "new") {
      const id = nextStickerId.current++;
      setStickers((all) => [...all, { ...newSticker(id, "cloud", all.filter((s) => isCloud(s.art)).length), photo }]);
      setSelectedSticker(id);
      setSelectedText(null);
      setAdjustingCloud(null);
    } else if (picking !== null) {
      updateSticker(picking, { photo });
    }
    setPicking(null);
  }
  function moveSticker(e: React.PointerEvent) {
    const g = stickerGesture.current;
    const stage = stageRef.current;
    if (!g || !stage) return;
    stickerPtrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = { x: e.clientX, y: e.clientY };
    const dx = p.x - g.start.x;
    const dy = p.y - g.start.y;
    const r = stage.getBoundingClientRect(); // 확대된 크기라서 손가락이 움직인 만큼 정확히 따라온다
    if (adjustingCloud === g.id && g.item.photo) {
      // 구름은 그대로 두고 안쪽 사진만. 손가락이 움직인 만큼(화면 px → 구름 좌표, 돌린 구름은 그 방향 기준) 옮긴다.
      const unit = ((g.item.size / 100) * r.width) / CLOUD_W;
      const a = (-g.item.rotate * Math.PI) / 180;
      updateSticker(g.id, { photo: moveCloudPhoto(g.item.photo, (dx * Math.cos(a) - dy * Math.sin(a)) / unit, (dx * Math.sin(a) + dy * Math.cos(a)) / unit) });
      return;
    }
    updateSticker(g.id, { x: Math.min(Math.max(0, g.item.x + (dx / r.width) * 100), 100), y: Math.min(Math.max(0, g.item.y + (dy / r.height) * 100), 100) });
  }
  function upSticker(e: React.PointerEvent) {
    stickerPtrs.current.delete(e.pointerId);
    if (stickerPtrs.current.size === 0) stickerGesture.current = null;
  }
  // 선택한 스티커의 오른쪽 아래 손잡이: 가운데에서 멀어지면 커지고, 돌리면 함께 돈다(마우스·한 손가락용).
  function startStickerHandle(e: React.PointerEvent<HTMLButtonElement>, item: Sticker) {
    e.stopPropagation();
    e.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const r = stage.getBoundingClientRect();
    const cx = r.left + (item.x / 100) * r.width;
    const cy = r.top + (item.y / 100) * r.height;
    const d0 = Math.max(10, Math.hypot(e.clientX - cx, e.clientY - cy));
    const a0 = Math.atan2(e.clientY - cy, e.clientX - cx);
    const node = e.currentTarget;
    node.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) =>
      updateSticker(item.id, {
        size: clampStickerSize((item.size * Math.hypot(ev.clientX - cx, ev.clientY - cy)) / d0),
        rotate: item.rotate + ((Math.atan2(ev.clientY - cy, ev.clientX - cx) - a0) * 180) / Math.PI,
      });
    const up = () => {
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", up);
    };
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", up);
    node.addEventListener("pointercancel", up);
  }
  // 글자의 왼쪽 위 손잡이를 돌리면 글자가 돈다.
  function startTextRotate(e: React.PointerEvent<HTMLButtonElement>) {
    e.stopPropagation();
    e.preventDefault();
    const id = selectedText;
    const item = texts.find((x) => x.id === id);
    const el = id === null ? null : stageRef.current?.querySelector<HTMLElement>(`[data-text-id="${id}"]`);
    if (id === null || !item || !el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const a0 = Math.atan2(e.clientY - cy, e.clientX - cx);
    const node = e.currentTarget;
    node.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => updateText(id, { rotate: item.rotate + ((Math.atan2(ev.clientY - cy, ev.clientX - cx) - a0) * 180) / Math.PI });
    const up = () => {
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", up);
    };
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", up);
    node.addEventListener("pointercancel", up);
  }

  // ── 두 손가락 = 화면 확대·이동 ──
  // 스티커·글자·사진 어디에 닿아도 같다. 한 손가락 조작 중에 두 번째 손가락이 닿으면 그 조작을 끝내고 확대로 바꾼다.
  // (그리기 중에는 DrawLayer가 같은 일을 한다.)
  const viewPtrs = useRef(new Map<number, Pt>());
  const viewPinch = useRef<{ d: number; mid: Pt; zoom: Zoom; origin: Pt; w: number; h: number } | null>(null);
  const dragStart = useRef<{ at: number; restore: () => void } | null>(null); // 방금 시작한 한 손가락 조작
  const twoFingers = () => {
    const [a, b] = [...viewPtrs.current.values()];
    return { d: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };
  function onViewDown(e: React.PointerEvent) {
    if (drawingOn || editingText !== null) return;
    // 처음 닿은 손가락이면 앞서 남은 기록을 지운다(뗀 신호를 놓쳐도 다음 터치를 두 손가락으로 보지 않게).
    if (e.isPrimary) {
      viewPtrs.current.clear();
      viewPinch.current = null;
    }
    viewPtrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (viewPtrs.current.size === 1) {
      const before = { stickers, texts, smallPos, xform };
      dragStart.current = {
        at: nowMs(),
        // 확대하려고 댄 첫 손가락이 살짝 움직인 것은 되돌린다(오래 끌던 것은 지금 자리에 그대로 둔다).
        restore: () => {
          setStickers(before.stickers);
          setTexts(before.texts);
          setSmallPos(before.smallPos);
          setXform(before.xform);
        },
      };
      return;
    }
    e.stopPropagation();
    if (viewPtrs.current.size > 2) return;
    if (dragStart.current && nowMs() - dragStart.current.at < 250) dragStart.current.restore();
    dragStart.current = null;
    stickerPtrs.current.clear();
    stickerGesture.current = null;
    textPtrs.current.clear();
    textGesture.current = null;
    pointers.current.clear();
    gesture.current = null;
    swipe.current = null;
    panDrag.current = null;
    photoTap.current = null;
    clearPendingEdit();
    const stage = stageRef.current;
    if (!stage) return;
    const r = stage.getBoundingClientRect();
    // origin: 확대·이동하기 전 틀의 가운데(화면 px)
    viewPinch.current = { ...twoFingers(), zoom: zoomView, origin: { x: r.left + r.width / 2 - zoomView.x, y: r.top + r.height / 2 - zoomView.y }, w: stage.offsetWidth, h: stage.offsetHeight };
  }
  function onViewMove(e: React.PointerEvent) {
    if (!viewPtrs.current.has(e.pointerId)) return;
    viewPtrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = viewPinch.current;
    if (!p) return;
    e.stopPropagation(); // 확대 중에는 스티커·사진이 손가락을 따라가지 않는다
    if (viewPtrs.current.size < 2) return;
    const now = twoFingers();
    const scale = Math.min(ZOOM_MAX, Math.max(1, (p.zoom.scale * now.d) / p.d));
    // 처음 손가락 사이에 있던 사진의 점이 지금 손가락 사이에 오도록 옮긴다.
    const px = (p.mid.x - p.origin.x - p.zoom.x) / p.zoom.scale;
    const py = (p.mid.y - p.origin.y - p.zoom.y) / p.zoom.scale;
    const mx = ((scale - 1) * p.w) / 2;
    const my = ((scale - 1) * p.h) / 2;
    setZoomView({ scale, x: Math.min(mx, Math.max(-mx, now.mid.x - p.origin.x - px * scale)), y: Math.min(my, Math.max(-my, now.mid.y - p.origin.y - py * scale)) });
  }
  function onViewUp(e: React.PointerEvent) {
    viewPtrs.current.delete(e.pointerId);
    if (viewPtrs.current.size === 0) viewPinch.current = null;
  }

  function onStageDown(e: React.PointerEvent<HTMLDivElement>) {
    const stage = stageRef.current;
    const el = e.target as HTMLElement;
    clearPendingEdit();
    const stickerEl = el.closest<HTMLElement | SVGElement>("[data-sticker]");
    const sg = stickerGesture.current;
    if (stage && editingText === null && (sg || (stickerEl && !textGesture.current && pointers.current.size === 0))) {
      const id = sg ? sg.id : Number(stickerEl!.getAttribute("data-sticker"));
      const item = stickers.find((s) => s.id === id);
      if (!item || stickerPtrs.current.size >= 1) return;
      swipe.current = null;
      stage.setPointerCapture(e.pointerId);
      stickerPtrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      stickerGesture.current = { id, start: { x: e.clientX, y: e.clientY }, item };
      setSelectedSticker(id);
      setSelectedText(null);
      if (adjustingCloud !== id) setAdjustingCloud(null);
      return;
    }
    setSelectedSticker(null);
    setAdjustingCloud(null);
    // 두 번째 손가락이 닿으면 쓸어 넘기기가 아니라 확대·축소다.
    if (swipe.current) swipe.current = null;
    else if (
      editingText === null &&
      selectedText === null &&
      pointers.current.size === 0 &&
      !el.closest("[data-text]") &&
      el.closest<HTMLElement>("[data-photo]")?.dataset.photo === "big"
    ) {
      swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: nowMs() };
    }
    if (textGesture.current) return;
    const textEl = el.closest<HTMLElement>("[data-text]");
    // 글자가 아닌 곳을 누르면 글자 선택이 풀린다(삭제 X 버튼도 함께 사라진다).
    if (!textEl) setSelectedText(null);
    // 글자를 눌렀다. 지금 고치는 글자면 입력창이 알아서 처리하고, 아니면 선택·이동·고치기 손짓을 시작한다.
    if (textEl) {
      const id = Number(textEl.dataset.textId);
      if (editingText !== id) startTextDown(e, id);
      return;
    }
    // 글자를 입력하는 중에는 사진이 딸려 움직이지 않게 사진 조작을 끈다.
    if (!stage || editingText !== null) return;
    stage.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const g = gesture.current;
    if (!g) {
      const target = el.closest<HTMLElement>("[data-photo]")?.dataset.photo as Slot | undefined;
      if (!target) {
        pointers.current.delete(e.pointerId);
        return;
      }
      // 선택 후 편집: 선택되지 않은 사진을 처음 만지면 선택만 하고, 그 터치로는 사진을 움직이지 않는다.
      const selectOnly = target !== editSlot;
      const next: Gesture = {
        target,
        mode: selectOnly ? "select" : target === "small" ? "frame" : "content",
        moved: false,
        start: { x: e.clientX, y: e.clientY },
        origin: smallPos,
        base: null,
      };
      if (!selectOnly) next.base = captureBase(next);
      gesture.current = next;
      if (selectOnly) setEditSlot(target);
    }
  }

  function onStageMove(e: React.PointerEvent<HTMLDivElement>) {
    const sw = swipe.current;
    if (sw && sw.id === e.pointerId && Math.abs(e.clientY - sw.y) > 70 && Math.abs(e.clientY - sw.y) > Math.abs(e.clientX - sw.x)) swipe.current = null; // 세로로 끄는 중이다
    if (stickerPtrs.current.has(e.pointerId)) {
      moveSticker(e);
      return;
    }
    if (textPtrs.current.has(e.pointerId)) {
      moveText(e);
      return;
    }
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const stage = stageRef.current;
    if (!g || !stage) return;

    if (g.mode === "select") {
      if (Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) >= 6) g.moved = true;
      return;
    }

    if (g.mode === "frame") {
      const rect = stage.getBoundingClientRect();
      if (Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) >= 6) g.moved = true;
      const smallHeightPct = (smallSize * (rect.width / rect.height)) / aspect;
      const x = g.origin.x + ((e.clientX - g.start.x) / rect.width) * 100;
      const y = g.origin.y + ((e.clientY - g.start.y) / rect.height) * 100;
      setSmallPos({
        x: Math.min(Math.max(0, x), 100 - smallSize),
        y: Math.min(Math.max(0, y), Math.max(0, 100 - smallHeightPct)),
      });
      return;
    }

    const base = g.base;
    if (!base) return;
    const el = stage.querySelector<HTMLElement>(`[data-photo-box="${g.target}"]`);
    if (!el) return;
    const now = [...pointers.current.values()].slice(0, 2).map(unstretch(g.target, el.getBoundingClientRect()).point);
    const m0x = base.pts.reduce((a, q) => a + q.x, 0) / base.pts.length;
    const m0y = base.pts.reduce((a, q) => a + q.y, 0) / base.pts.length;
    const mx = now.reduce((a, q) => a + q.x, 0) / now.length;
    const my = now.reduce((a, q) => a + q.y, 0) / now.length;
    if (Math.hypot(mx - m0x, my - m0y) >= 6) g.moved = true;
    if (base.zoomOnly && now.length < 2) return; // 큰 사진은 한 손가락으로 움직이지 않는다
    const next = computeXform(base, now);
    setXform((all) => ({ ...all, [g.target]: next }));
  }

  function onStageUp(e: React.PointerEvent<HTMLDivElement>, cancelled = false) {
    const sw = swipe.current;
    if (sw && sw.id === e.pointerId) {
      swipe.current = null;
      const dx = e.clientX - sw.x;
      const dy = e.clientY - sw.y;
      if (!cancelled && Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.8 && nowMs() - sw.t < 1000) cycleFilter(dx < 0 ? 1 : -1);
    }
    if (stickerPtrs.current.has(e.pointerId)) {
      upSticker(e);
      return;
    }
    if (textPtrs.current.has(e.pointerId)) {
      upText(e, cancelled);
      return;
    }
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    if (!g) return;
    if (pointers.current.size > 0) {
      // 손가락 하나를 떼도 남은 손가락으로 이어서 편집한다(사진이 튀지 않게 기준을 다시 잡는다).
      if (g.mode !== "select") g.base = captureBase(g);
      return;
    }
    gesture.current = null;
    // 거의 움직이지 않은 한 손가락 탭이다. 같은 사진을 빠르게(0.35초 안, 30px 이내) 두 번 탭하면 위치와 크기를 서로 바꾼다.
    // 한 번만 탭한 것은 아무 일도 하지 않는다(실수로 바뀌지 않도록).
    if (cancelled || g.moved) return;
    const now = nowMs();
    const prev = photoTap.current;
    if (prev && prev.target === g.target && now - prev.time < 350 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 30) {
      photoTap.current = null;
      if (!decorate) swap();
    } else {
      photoTap.current = { time: now, x: e.clientX, y: e.clientY, target: g.target };
    }
  }

  // ── 편집 영역: 틀은 고정, 스크롤하면 사진이 움직인다 ──
  // 선택한 사진(editSlot)을 밀면(터치로 빈 테두리 밀기, 마우스 휠·트랙패드) 틀은 그대로이고
  // 사진이 틀 아래에서 움직인다. 틀 밖으로 잘린 부분이 틀 안으로 들어온다. 사진은 틀을 덮을 수 있는 범위 안에서만 움직인다.
  const viewportRef = useRef<HTMLDivElement>(null);
  const panDrag = useRef<{ id: number; x: number; y: number } | null>(null);
  const panByRef = useRef<(dx: number, dy: number) => void>(() => undefined);

  function panBy(dx: number, dy: number) {
    const el = stageRef.current?.querySelector<HTMLElement>(`[data-photo-box="${editSlot}"]`);
    if (!el) return;
    const target = editSlot;
    const rect = unstretch(target, el.getBoundingClientRect()).rect;
    setXform((all) => ({ ...all, [target]: panXform(all[target], rect, coverOf(rect, ratio[target]), dx / stretch[target].x, dy / stretch[target].y, target === "big") }));
  }
  useEffect(() => {
    panByRef.current = panBy;
  });

  // 마우스 휠·트랙패드 스크롤. 스크롤한 방향으로 화면이 따라가는 것처럼 사진이 반대로 움직인다.
  useEffect(() => {
    const v = viewportRef.current;
    if (!v) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return; // 트랙패드 확대 제스처는 건드리지 않는다
      if (v.querySelector('[aria-label="그리기 판"]')) {
        // 그리는 중에는 휠이 화면 확대다.
        e.preventDefault();
        setZoomView((z) => {
          const scale = Math.min(ZOOM_MAX, Math.max(1, z.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
          return scale === 1 ? NO_ZOOM : { ...z, scale };
        });
        return;
      }
      e.preventDefault(); // 페이지가 같이 스크롤되지 않게 한다
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? v.clientHeight : 1;
      panByRef.current(-e.deltaX * unit, -e.deltaY * unit);
    };
    v.addEventListener("wheel", onWheel, { passive: false });
    return () => v.removeEventListener("wheel", onWheel);
  }, [editing]);

  // 터치·마우스로 밀기: 사진 틀 바깥의 빈 테두리를 끌면 사진이 손가락을 따라 움직인다.
  function onViewportDown(e: React.PointerEvent<HTMLDivElement>) {
    const t = e.target as HTMLElement;
    if (t.closest("[data-text]") || t !== e.currentTarget) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    panDrag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }
  function onViewportMove(e: React.PointerEvent<HTMLDivElement>) {
    const p = panDrag.current;
    if (!p || p.id !== e.pointerId) return;
    panBy(e.clientX - p.x, e.clientY - p.y);
    p.x = e.clientX;
    p.y = e.clientY;
  }
  function onViewportUp(e: React.PointerEvent<HTMLDivElement>) {
    if (panDrag.current?.id === e.pointerId) panDrag.current = null;
  }

  // ── 네 모서리 조절점 ──
  // 선택한 사진(editSlot)의 변형된 모양 네 모서리에 동그라미를 얹는다. 작은 사진은 반대쪽 모서리를 고정한 채 가로·세로를 따로,
  // 큰 사진은 가운데를 기준으로 비율을 유지하며 확대·축소만 된다. 사진 틀의 화면 위치는 DOM에서 직접 재서 쓴다(프레임·구성마다 달라서).
  const drawingOn = tab === "draw";
  const view = zoomView; // 화면 확대·이동(보는 것만 바뀌고 저장에는 영향이 없다)
  const newStroke = (): Omit<Stroke, "points"> => {
    const set =
      pen === "eraser" ? { color: "#000000", width: eraser, opacity: 100 } : pen === "soften" ? { color: "#000000", width: soften.width, opacity: soften.strength } : pens[pen];
    return { kind: pen, color: set.color, width: set.width / 1080, opacity: set.opacity / 100, seed: Math.floor(Math.random() * 1e9) };
  };
  const showHandles = editing && editingText === null && selectedSticker === null && !drawingOn;
  // 겹치기 구성의 작은 사진은 프레임 자체의 크기·모양을, 그 밖에는 프레임 안의 사진을 바꾼다.
  const frameHandles = editSlot === "small";
  type HandleBox = { left: number; top: number; width: number; height: number; vw: number; vh: number };
  const [handleBox, setHandleBox] = useState<HandleBox | null>(null);
  const [, bumpLayout] = useState(0);

  // 사진 틀 위치는 렌더마다 달라질 수 있어 매번 재고, 값이 같으면 상태를 바꾸지 않는다(무한 갱신 없음).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const view = viewportRef.current;
    const el = showHandles
      ? stage?.querySelector<HTMLElement>(frameHandles ? '[data-photo="small"]' : `[data-photo-box="${editSlot}"]`)
      : null;
    if (!stage || !view || !el) {
      setHandleBox((prev) => (prev ? null : prev));
      return;
    }
    // 편집 영역 기준 위치
    const vr = view.getBoundingClientRect();
    const br = el.getBoundingClientRect();
    const next = { left: br.left - vr.left, top: br.top - vr.top, width: br.width, height: br.height, vw: vr.width, vh: vr.height };
    setHandleBox((prev) =>
      prev && (Object.keys(next) as (keyof HandleBox)[]).every((k) => Math.abs(prev[k] - next[k]) < 0.5) ? prev : next,
    );
  });

  // 화면 크기가 바뀌면 조절점 위치를 다시 잰다.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const ro = new ResizeObserver(() => bumpLayout((n) => n + 1));
    ro.observe(stage);
    return () => ro.disconnect();
  }, [editing]);

  // 선택한 글자의 오른쪽 위 모서리 위치(편집 영역 기준). 선택이 풀리거나 글자를 직접 고치는 중에는 없다.
  const [deleteBtn, setDeleteBtn] = useState<{ x: number; y: number; bx: number; by: number; l: number } | null>(null);
  // 글자는 끌려 움직이므로 렌더마다 재고, 값이 같으면 상태를 바꾸지 않는다(무한 갱신 없음).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const view = viewportRef.current;
    const el =
      view && editing && selectedText !== null && editingText !== selectedText
        ? stageRef.current?.querySelector<HTMLElement>(`[data-text-id="${selectedText}"]`)
        : null;
    if (!view || !el) {
      setDeleteBtn((prev) => (prev ? null : prev));
      return;
    }
    const vr = view.getBoundingClientRect();
    const tr = el.getBoundingClientRect();
    const next = { x: tr.right - vr.left, y: tr.top - vr.top, bx: tr.right - vr.left, by: tr.bottom - vr.top, l: tr.left - vr.left };
    setDeleteBtn((prev) =>
      prev && (Object.keys(next) as (keyof typeof next)[]).every((k) => Math.abs(prev[k] - next[k]) < 0.5) ? prev : next,
    );
  });

  function onCornerDown(e: React.PointerEvent<HTMLDivElement>, corner: Corner) {
    e.stopPropagation(); // 사진 이동·확대 제스처로 넘어가지 않게 한다
    const stage = stageRef.current;
    const el = stage?.querySelector<HTMLElement>(frameHandles ? '[data-photo="small"]' : `[data-photo-box="${editSlot}"]`);
    if (!stage || !el) return;
    const node = e.currentTarget;
    node.setPointerCapture(e.pointerId);
    const target = editSlot;
    const u = unstretch(target, el.getBoundingClientRect());
    const from = u.point({ x: e.clientX, y: e.clientY });
    const box = u.rect;
    // 작은 사진 틀은 내려간 사진 층 안에서 움직인다.
    const sr = stage.getBoundingClientRect();
    const stageRect = { left: sr.left, top: sr.top + (space / 100) * sr.height, width: sr.width, height: sr.height };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const to = u.point({ x: ev.clientX, y: ev.clientY });
      if (frameHandles) {
        const f = dragFrameCorner({ stage: stageRect, box, corner, from }, to);
        setSmallSize(f.size);
        setSmallAspect(f.aspect);
        setSmallPos({ x: f.x, y: f.y });
      } else {
        const rect = box;
        const start = { xf: xform[target], rect, cover: coverOf(rect, ratio[target]), corner, from, zoomOnly: target === "big" };
        setXform((all) => ({ ...all, [target]: dragCorner(start, to) }));
      }
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", up);
    };
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", up);
    node.addEventListener("pointercancel", up);
  }

  return (
    <section className="flex flex-col gap-4">
      <svg width="0" height="0" className="absolute" aria-hidden>
        <defs>
          <clipPath id="dual-heart" clipPathUnits="objectBoundingBox">
            <path d="M0.5,1 C0.1,0.68 0,0.45 0,0.3 C0,0.13 0.12,0 0.27,0 C0.37,0 0.46,0.06 0.5,0.15 C0.54,0.06 0.63,0 0.73,0 C0.88,0 1,0.13 1,0.3 C1,0.45 0.9,0.68 0.5,1Z" />
          </clipPath>
        </defs>
      </svg>
      {screenFlash && <div className="fixed inset-0 z-50 bg-white" aria-hidden="true" />}
      {target && !editing && (
        <p role="status" className="text-center text-sm font-bold">
          {target.error ?? (target.person ? `${displayName(target.person)}에게 보낼 사진` : "받는 사람 확인 중...")}
        </p>
      )}
      {!bothTaken && !decorate && (
        <div className="-mx-4 -my-6 flex h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] flex-col [container-type:size]">
          {/* 머리글: 로고 + 지금 몇 번째 사진인지. 남는 높이는 이 칸이 가져가고, 내용은 아래 선에 붙인다. */}
          <div className="flex min-h-[75px] flex-1 items-end justify-between pb-2 pl-0 pr-4">
            <h1 className="-mb-1 ml-0.5">
              <Logo />
            </h1>
            {half ? (
              half.header
            ) : (
            <p className="flex items-baseline gap-1.5" aria-live="polite">
              <span className="text-[28px] leading-none" style={{ fontFamily: "var(--font-anton), sans-serif" }}>
                {slot === "big" ? 1 : 2}/2
              </span>
              <span className="text-xs font-bold">{facing === "environment" ? "후면" : "전면"} 촬영</span>
            </p>
            )}
          </div>
          <div
            className="relative mx-auto w-auto flex-none overflow-hidden border-y bg-black"
            style={{ height: "min(133.333cqw, calc(100cqh - 75px - 120px))", aspectRatio: "3 / 4" }}
          >
            {(cameraErr || error) && (
              <div className="absolute inset-x-0 top-0 z-30 flex flex-col gap-2 bg-background p-3 text-foreground">
                <CameraHelp inApp={inApp} problem={cameraErr} onRetry={() => setRetryCount((n) => n + 1)} />
                {error && <p className="text-sm text-red-500">{error}</p>}
              </div>
            )}
            {auto && auto.slot === slot && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/25 text-white">
                <span className="text-8xl font-medium leading-none" aria-live="assertive">
                  {auto.left > 0 ? auto.left : "…"}
                </span>
                <span className="text-sm">
                  {auto.left > 0 ? `${SHOT_LABEL[auto.slot]} 사진(${facing === "environment" ? "후면" : "전면"})이 ${auto.left}초 뒤 자동으로 찍혀요` : "찍는 중"}
                </span>
                <button onClick={() => setAuto(null)} className="h-11 border border-white px-4 text-sm">
                  자동 촬영 취소
                </button>
              </div>
            )}
            {(facing === "user" || torchOk || isMobile) && (
              <button
                onClick={() => setFlashOn((v) => !v)}
                disabled={facing === "environment" && !torchOk}
                aria-pressed={flashOn}
                aria-label={flashOn ? "플래시 끄기" : "플래시 켜기"}
                title={facing === "environment" && !torchOk ? "이 기기는 후면 플래시를 지원하지 않아요" : flashOn ? "플래시 켜짐" : "플래시 꺼짐"}
                className={`absolute right-3 top-3 z-20 flex h-11 w-11 items-center justify-center rounded-full border ${
                  facing === "environment" && !torchOk
                    ? "border-[#767676] bg-black/40 text-[#767676]"
                    : flashOn
                      ? "border-white bg-white text-black"
                      : "border-white bg-black/55 text-white"
                }`}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill={flashOn ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                  <path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2Z" />
                  {!flashOn && <path d="M3 3l18 18" strokeLinecap="round" />}
                </svg>
              </button>
            )}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover"
              style={{ transform: `${facing === "user" ? "scaleX(-1) " : ""}scale(${digital})` }}
            />
            {/* 3×3 구도선: 미리보기 위에만 겹쳐 그리는 화면 요소라서, 찍은 사진·편집·게시물에는 들어가지 않는다. */}
            {guideOn && (
              <div
                aria-hidden="true"
                data-capture-guide="3x3"
                className="pointer-events-none absolute inset-0 z-[5]"
                style={{
                  backgroundImage:
                    "linear-gradient(90deg,transparent calc(33.33% - .5px),rgba(255,255,255,.35) calc(33.33% - .5px) calc(33.33% + .5px),transparent calc(33.33% + .5px) calc(66.66% - .5px),rgba(255,255,255,.35) calc(66.66% - .5px) calc(66.66% + .5px),transparent calc(66.66% + .5px)),linear-gradient(180deg,transparent calc(33.33% - .5px),rgba(255,255,255,.35) calc(33.33% - .5px) calc(33.33% + .5px),transparent calc(33.33% + .5px) calc(66.66% - .5px),rgba(255,255,255,.35) calc(66.66% - .5px) calc(66.66% + .5px),transparent calc(66.66% + .5px))",
                }}
              />
            )}
            {half?.overlay}
            <button
              type="button"
              onClick={toggleGuide}
              aria-pressed={guideOn}
              aria-label={guideOn ? "격자 끄기" : "격자 켜기"}
              className={`absolute bottom-3 right-3 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-white ${guideOn ? "bg-white text-black" : "bg-black/55 text-white"}`}
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <rect x="4" y="4" width="16" height="16" />
                <path d="M9.33 4v16M14.67 4v16M4 9.33h16M4 14.67h16" />
                {!guideOn && <path d="M3 21L21 3" strokeWidth="2.6" />}
              </svg>
            </button>
            {/* 이 기기가 줄 수 있는 배율만 보인다. 선택한 배율은 미리보기와 찍힌 사진에 똑같이 적용된다. */}
            {zoomChoices(wide).length > 1 && (
              <div role="group" aria-label="배율" className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center gap-2">
                {zoomChoices(wide).map((z) => {
                  const on = Math.abs(zoom - z) < 0.05;
                  return (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setZoom(z)}
                      aria-pressed={on}
                      aria-label={`${z}배`}
                      className={`pointer-events-auto h-11 min-w-11 rounded-full border border-white px-2 text-sm font-bold ${on ? "bg-white text-black" : "bg-black/55 text-white"}`}
                    >
                      {z}×
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          {/* 조작 줄: 전환 · 셔터 · 다음(또는 첫) 사진 칸 */}
          <div className="grid h-[120px] grid-cols-[1fr_auto_1fr] items-center px-6">
            <div className="flex flex-col items-center gap-1.5 justify-self-start">
              {isMobile && !half ? (
                <>
                  <button
                    onClick={toggleFacing}
                    aria-label={`카메라를 ${facing === "user" ? "후면" : "전면"}으로 바꾸기`}
                    className="flex h-[52px] w-[52px] items-center justify-center rounded-full border"
                  >
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 11a8 8 0 0 1 14-4.5L20 9M20 13a8 8 0 0 1-14 4.5L4 15" />
                      <path d="M20 4v5h-5M4 20v-5h5" />
                    </svg>
                  </button>
                  <span className="text-[11px] font-bold">전환</span>
                </>
              ) : null}
            </div>
            <button onClick={capture} aria-label={half ? "내 사진 촬영" : `${SHOT_LABEL[slot]} 사진 촬영`} className="flex h-[88px] w-[88px] items-center justify-center rounded-full border-[3px] p-[5px]">
              <span className="h-full w-full rounded-full bg-foreground" />
            </button>
            <div className="flex flex-col items-center gap-1.5 justify-self-end">
              {half ? half.footer : slot === "small" && photos.big ? (
                <>
                  <button onClick={() => retake("big")} aria-label="첫 번째 다시 찍기" className="h-[52px] w-[40px] overflow-hidden rounded-md border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photos.big} alt="첫 번째 사진" className="h-full w-full object-cover" />
                  </button>
                  <span className="text-[11px] font-bold">다시 찍기</span>
                </>
              ) : (
                <>
                  <span
                    aria-hidden="true"
                    className="flex h-[52px] w-[40px] items-center justify-center rounded-md border border-dashed text-xl"
                    style={{ fontFamily: "var(--font-anton), sans-serif" }}
                  >
                    2
                  </span>
                  <span className="text-[11px] font-bold">{facing === "environment" ? "전면" : "후면"}</span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {bothTaken && !confirmed && checking && (
        <PrivacyCheck
          photos={{ big: photos.big!, small: photos.small! }}
          facings={facings}
          onDone={(r) => {
            // 흔들린 사진을 다시 찍기로 했으면 촬영으로 돌아간다.
            if (r.retake.length > 0) {
              r.retake.forEach(retake);
              setChecking(false);
              return;
            }
            // 두 사진의 색감을 기기 안에서 분석해 자동으로 맞춘다(실패하면 보정 없이 계속한다). 끝날 때까지 점검 화면의 "적용하는 중"이 보인다.
            void (async () => {
              let out = r.photos;
              let result: Awaited<ReturnType<typeof matchPhotos>> | null = null;
              try {
                result = await matchPhotos(r.photos);
                if (result.changed) out = result.matched;
              } catch (e) {
                console.warn("색감 매칭 실패", e);
              }
              // 어두운 사진 밝게 하기는 색감을 맞춘 사진을 기준으로 다시 계산해 이중으로 밝아지지 않게 한다.
              const brighten = { ...r.brighten };
              if (result?.changed) {
                for (const sl of ["big", "small"] as Slot[]) {
                  if (brighten[sl] === undefined) continue;
                  try {
                    brighten[sl] = brightenTo(await analyzeQuality(out[sl]));
                  } catch {
                    // 계산이 안 되면 처음 값을 쓴다.
                  }
                }
              }
              setOriginals({ big: photos.big!, small: photos.small! });
              setPhotos(out);
              setMatch(result?.changed ? { report: result.report, before: r.photos, after: result.matched, on: true } : null);
              // 어두운 사진은 편집기의 밝기 값으로 올린다(원본은 그대로이고 보정 탭에서 되돌릴 수 있다).
              setAdjust((a) => {
                const next = { ...a };
                for (const sl of ["big", "small"] as Slot[]) {
                  const v = brighten[sl];
                  if (v !== undefined) next[sl] = { ...a[sl], brightness: v };
                }
                return next;
              });
              setChecking(false);
              setConfirmed(true);
              if (result?.changed) setTab("match");
            })();
          }}
        />
      )}

      {bothTaken && !confirmed && !checking && (
        <div className="flex flex-col gap-4" aria-label="촬영 확인">
          <p className="text-sm" style={{ color: "#555555" }}>
            찍은 사진을 확인하세요. 마음에 안 들면 그 사진만 다시 찍을 수 있어요.
          </p>
          {/* 합쳐진 모양 미리보기: 첫 번째 사진이 큰 사진, 두 번째 사진이 작은 사진 */}
          <div className="relative mx-auto aspect-[3/4] w-[min(100%,calc(46dvh*0.75))] overflow-hidden bg-[#F2F2F2]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photos.big!} alt="큰 사진" className="h-full w-full object-cover" />
            <div className="absolute overflow-hidden rounded-xl bg-white shadow-lg" style={{ left: "6%", top: "6%", width: "32%", aspectRatio: "3 / 4" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photos.small!} alt="작은 사진" className="h-full w-full object-cover" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <button onClick={() => retake("big")} className="h-11 border">
              첫 번째 다시 찍기
            </button>
            <button onClick={() => retake("small")} className="h-11 border">
              두 번째 다시 찍기
            </button>
          </div>
          <button onClick={() => setChecking(true)} className="h-12 bg-foreground font-medium text-background">
            꾸미기
          </button>
        </div>
      )}

      {editing && (
        <div
          ref={rootRef}
          className="fixed inset-x-0 z-10 flex h-dvh flex-col overflow-hidden bg-background [container-type:size]"
          style={rootStyle}
        >
          {/* 위에 머리글(높이 고정), 그 아래 사진(크기 고정), 남는 아래쪽은 도구 패널 자리. 패널을 열고 닫거나 키보드가 올라와도 사진 크기는 변하지 않는다. */}
          <div className="relative z-30 h-16 flex-none border-b bg-background">
            <div className="mx-auto flex h-16 w-full max-w-xl items-center justify-between px-4">
              {editingText === null ? (
                <button
                  type="button"
                  onClick={() => {
                    if (decorate) {
                      decorate.onBack();
                      return;
                    }
                    retake("big");
                    retake("small");
                  }}
                  className="flex min-h-11 items-center gap-1 text-base font-bold"
                >
                  <span aria-hidden>‹</span> {decorate ? "다른 사진" : "다시 찍기"}
                </button>
              ) : (
                <span />
              )}
              {editingText === null ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setTab((cur) => (cur === "save" ? null : "save"))}
                    className={`h-11 px-3 text-base font-bold ${tab === "save" ? "bg-sel text-sel-ink ring-1 ring-foreground" : ""}`}
                  >
                    저장
                  </button>
                  <button
                    type="button"
                    onClick={openPost}
                    disabled={preparingPost}
                    className="h-11 bg-foreground px-6 text-base font-extrabold text-background disabled:opacity-50"
                  >
                    {preparingPost ? "…" : target ? "다음" : "게시"}
                  </button>
                </div>
              ) : (
                // 키보드를 닫고 어두운 막을 걷고, 글자는 사진에 남긴다.
                <button
                  type="button"
                  // 누르는 순간 입력창에서 포커스가 빠지며 먼저 끝나 버리지 않도록 기본 동작을 막는다.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={finishEditing}
                  className="h-11 px-5 text-base font-extrabold"
                >
                  완료
                </button>
              )}
            </div>
          </div>
          {/* 사진은 화면 폭에 꽉 차게(3:4). 글자를 입력할 때 키보드에 가려지면 사진 전체를 위로 올릴 뿐 크기·글자 위치는 그대로이다. */}
            <div
              ref={photoWrapRef}
              className="relative mx-auto flex-none"
              style={{
                // 도구를 열면 사진을 조금 줄이고 아래 옵션 칸을 넓힌다(닫으면 원래 크기). 획·스티커는 사진 너비 기준이라 그대로다.
                height: `min(${100 / stageAspect}cqw, calc(100cqh - 4rem - ${tab === null ? "11rem" : "min(20rem, 42cqh)"}))`,
                aspectRatio: stageAspect,
                transform: photoShift ? `translateY(${photoShift}px)` : undefined,
                transition: "transform 150ms ease-out",
              }}
            >
              {/* 편집 영역. 사진 틀(잘라내기 영역)은 고정이고, 틀 바깥의 빈 테두리를 밀거나
                  휠로 스크롤하면 사진이 틀 아래에서 움직인다. 사진·조절점·글자를 만지면 편집이다. */}
              <div
                ref={viewportRef}
                onPointerDownCapture={onViewDown}
                onPointerMoveCapture={onViewMove}
                onPointerUpCapture={onViewUp}
                onPointerCancelCapture={onViewUp}
                onPointerDown={onViewportDown}
                onPointerMove={onViewportMove}
                onPointerUp={onViewportUp}
                onPointerCancel={onViewportUp}
                className="relative w-full overflow-hidden overscroll-contain bg-[#F2F2F2]"
                style={{ touchAction: "none", aspectRatio: stageAspect }}
              >
                {/* 틀 밖으로 잘린 큰 사진 부분을 흐리게 보여 준다(저장되는 이미지는 틀 안쪽뿐이다). */}
                  <div
                    aria-hidden
                    className="pointer-events-none absolute [container-type:size]"
                    style={{ left: `${STAGE_OFFSET_PCT}%`, top: `${STAGE_OFFSET_PCT}%`, width: `${STAGE_PCT}%`, aspectRatio: stageAspect }}
                  >
                    <PhotoImg
                      src={photos.big!}
                      alt=""
                      ratio={ratio.big}
                      xform={xform.big}
                      filter={filterOf(adjust.big, filters.big)}
                      opacity={0.35}
                    />
                  </div>
                <div
                  ref={stageRef}
                  onPointerDown={onStageDown}
                  onClick={onStageClick}
                  onPointerMove={onStageMove}
                  onPointerUp={onStageUp}
                  onPointerCancel={(e) => onStageUp(e, true)}
                  className="absolute overflow-hidden rounded-2xl bg-white [container-type:inline-size]"
                  style={{
                    left: `${STAGE_OFFSET_PCT}%`,
                    top: `${STAGE_OFFSET_PCT}%`,
                    width: `${STAGE_PCT}%`,
                    aspectRatio: stageAspect,
                    touchAction: "none",
                    transform: view.scale === 1 ? undefined : `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
                  }}
                >
                  <div data-photo-layer className="absolute inset-0" style={{ transform: `translateY(${space}%)` }}>
                    <div
                      data-photo="big"
                      data-photo-box="big"
                      className="absolute inset-0 overflow-hidden bg-white [container-type:size]"
                      style={{ transform: `scale(${stretch.big.x}, ${stretch.big.y})` }}
                    >
                      <PhotoImg
                        src={photos.big!}
                        alt="큰 사진"
                        ratio={ratio.big}
                        xform={xform.big}
                        filter={filterOf(adjust.big, filters.big)}
                      />
                      <TextureLayers active={textures.big} />
                    </div>
                    {photos.small && (
                      <div
                        data-photo="small"
                        className="absolute cursor-grab drop-shadow-lg"
                        style={{
                          width: `${smallSize}%`,
                          aspectRatio: aspect,
                          left: `${smallPos.x}%`,
                          top: `${smallPos.y}%`,
                          transform: `scale(${stretch.small.x}, ${stretch.small.y})`,
                        }}
                      >
                        <div
                          className="h-full w-full overflow-hidden"
                          style={shapeStyle(frame, border)}
                        >
                          <div
                            data-photo-box="small"
                            className="relative h-full w-full overflow-hidden [container-type:size]"
                            style={{ background: border.on ? border.color : "white", ...innerShapeStyle(frame, border) }}
                          >
                            <PhotoImg
                              src={photos.small}
                              alt="작은 사진"
                              ratio={ratio.small}
                              xform={xform.small}
                              filter={filterOf(adjust.small, filters.small)}
                            />
                            <TextureLayers active={textures.small} />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  {fisheye.on && <FisheyeLayer version={fisheyeVersion} render={renderPhotoLayer} />}
                  {decorate && border.on && (
                    <div aria-hidden className="pointer-events-none absolute inset-0" style={{ border: `${border.thickness}cqw solid ${border.color}` }} />
                  )}
                  {/* 스티커. 그려진 순서가 쌓인 순서다. 프레임 장식은 그려진 부분만 눌린다. */}
                  {stickers.map((st) => {
                    const art = st.cutout ? { w: st.cutout.ratio, h: 1 } : artOf(st.art, st.color, stageAspect);
                    const frameArt = !st.cutout && kindOf(st.art) === "frame" && !isCloud(st.art);
                    return (
                      <div
                        key={st.id}
                        data-sticker={st.id}
                        aria-label={labelOf(st.art)}
                        className="absolute cursor-grab touch-none"
                        style={{
                          left: `${st.x}%`,
                          top: `${st.y}%`,
                          width: `${st.size}%`,
                          aspectRatio: `${art.w} / ${art.h}`,
                          transform: `translate(-50%, -50%) rotate(${st.rotate}deg)`,
                          pointerEvents: frameArt ? "none" : undefined,
                        }}
                      >
                        {st.cutout ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={st.cutout.src} alt="" draggable={false} className="block h-full w-full" />
                        ) : isCloud(st.art) ? <CloudArt photo={st.photo} tail={Boolean(st.tail)} tailAngle={st.tailAngle} /> : <StickerArt art={st.art} color={st.color} aspect={stageAspect} hit={frameArt} />}
                      </div>
                    );
                  })}
                  {/* 글자를 입력하는 동안 사진을 살짝 어둡게 해서 글자가 잘 보이게 한다(완료를 누르면 걷힌다). */}
                  {editingText !== null && <div aria-hidden data-text-dim className="pointer-events-none absolute inset-0 bg-black/45" />}
                  {texts.map((t) => {
                    const style: React.CSSProperties = {
                      left: `${t.x}%`,
                      top: `${t.y}%`,
                      fontSize: `${t.size}cqw`,
                      fontFamily: fontCss(t.font),
                      fontWeight: t.weight,
                      transform: textTransform(t),
                      transformOrigin: "0 0",
                      color: t.color,
                      ...(t.outline
                        ? {
                            // 윤곽선을 먼저 그리고 글자를 그 위에 얹는다(저장 이미지와 같은 모양).
                            WebkitTextStroke: `${OUTLINE_WIDTH_EM}em ${t.outlineColor}`,
                            paintOrder: "stroke fill",
                            strokeLinejoin: "round",
                          }
                        : {}),
                    };
                    if (editingText === t.id) {
                      // 사진 위에서 바로 고치는 중. Enter는 줄바꿈이고, Esc나 바깥을 누르면 끝난다.
                      // 숨은 span이 글자 크기만큼 칸을 늘려 textarea가 내용에 맞게 커진다.
                      return (
                        <div
                          key={t.id}
                          data-text
                          data-text-id={t.id}
                          className="absolute grid outline-2 outline-pink-500"
                          style={style}
                        >
                          <span
                            aria-hidden
                            className="invisible col-start-1 row-start-1 whitespace-pre leading-tight"
                          >
                            {(t.text || "텍스트 입력") + "\n "}
                          </span>
                          <textarea
                            autoFocus
                            wrap="off"
                            rows={1}
                            aria-label="텍스트 직접 수정"
                            placeholder="텍스트 입력"
                            value={t.text}
                            maxLength={MAX_TEXT_LENGTH}
                            onFocus={(e) => {
                              // 눌러서 들어오면 끝에 커서를 둔다.
                              const n = e.currentTarget.value.length;
                              e.currentTarget.setSelectionRange(n, n);
                            }}
                            onChange={(e) => updateText(t.id, { text: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") e.currentTarget.blur();
                            }}
                            onBlur={(e) => {
                              // 키보드 위 조절 줄(글꼴·색·크기·윤곽선)로 포커스가 옮겨 가는 것은 입력이 끝난 것이 아니다.
                              const next = e.relatedTarget as Node | null;
                              if (next && textControlsRef.current?.contains(next)) return;
                              finishEditing();
                            }}
                            className="col-start-1 row-start-1 m-0 resize-none overflow-hidden whitespace-pre border-0 bg-transparent p-0 leading-tight outline-none placeholder:text-current placeholder:opacity-50"
                            style={{
                              font: "inherit",
                              color: "inherit",
                              WebkitTextStroke: "inherit",
                              paintOrder: "inherit",
                              width: 0, // 기본 너비가 상자를 넓히지 않도록 하고,
                              minWidth: "100%", // 숨은 span이 정한 칸에 맞춘다.
                            }}
                          />
                        </div>
                      );
                    }
                    return (
                      <div
                        key={t.id}
                        data-text
                        data-text-id={t.id}
                        className={`absolute cursor-grab touch-none whitespace-pre leading-tight ${
                          selectedText === t.id
                            ? "outline-2 outline-dashed outline-pink-400"
                            : ""
                        }`}
                        style={style}
                      >
                        {t.text || " "}
                      </div>
                    );
                  })}
                  <DrawLayer
                    strokes={drawing.strokes}
                    active={drawingOn}
                    make={newStroke}
                    onStroke={(st) => setDrawing((d) => ({ strokes: [...d.strokes, st], redo: [] }))}
                    zoom={view}
                    onZoom={setZoomView}
                  />
                </div>

                {handleBox && (
                  <>
                    {/* 사진의 현재 모양(틀 밖까지)을 점선으로 보여 준다. */}
                    {!frameHandles && (
                      <div
                        aria-hidden
                        className="pointer-events-none absolute border border-dashed border-black"
                        style={(() => {
                          const box = { left: handleBox.left, top: handleBox.top, width: handleBox.width, height: handleBox.height };
                          const show = stretchedPoint(box, stretch[editSlot]);
                          const inner = unstretchedBox(box, stretch[editSlot]);
                          const tl = show(cornerPoint(inner, xform[editSlot], CORNERS[0], coverOf(inner, ratio[editSlot])));
                          const br = show(cornerPoint(inner, xform[editSlot], CORNERS[3], coverOf(inner, ratio[editSlot])));
                          return { left: tl.x, top: tl.y, width: br.x - tl.x, height: br.y - tl.y };
                        })()}
                      />
                    )}
                    {CORNERS.map((c) => {
                      const box = { left: handleBox.left, top: handleBox.top, width: handleBox.width, height: handleBox.height };
                      const inner = unstretchedBox(box, stretch[editSlot]);
                      const p0 = frameHandles
                        ? cornerPoint(box, NO_XFORM, c, box)
                        : stretchedPoint(box, stretch[editSlot])(cornerPoint(inner, xform[editSlot], c, coverOf(inner, ratio[editSlot])));
                      // 모서리가 편집 영역 밖으로 나가도 조절점은 안쪽 가장자리에 남겨서 잡을 수 있게 한다(사진을 밀면 실제 위치로 온다).
                      const p = { x: Math.min(Math.max(p0.x, 14), handleBox.vw - 14), y: Math.min(Math.max(p0.y, 14), handleBox.vh - 14) };
                      return (
                        <div
                          key={`${c.cx},${c.cy}`}
                          onPointerDown={(e) => onCornerDown(e, c)}
                          role="button"
                          aria-label={`${SLOT_LABEL[editSlot]} ${frameHandles ? "프레임" : ""} ${c.cy < 0 ? "위" : "아래"} ${c.cx < 0 ? "왼쪽" : "오른쪽"} 모서리 조절`}
                          className="absolute z-10 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center"
                          style={{ left: p.x, top: p.y, touchAction: "none" }}
                        >
                          <span className="block h-[18px] w-[18px] rounded-full border-2 border-black bg-white shadow" />
                        </div>
                      );
                    })}
                  </>
                )}
                <div className="pointer-events-none absolute inset-0 z-20" style={{ transform: view.scale === 1 ? undefined : `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
                {editingText === null &&
                  !drawingOn &&
                  adjustingCloud === null &&
                  stickers
                    .filter((st) => st.id === selectedSticker)
                    .map((st) => {
                      const art = st.cutout ? { w: st.cutout.ratio, h: 1 } : artOf(st.art, st.color, stageAspect);
                      return (
                        <div
                          key={st.id}
                          data-sticker-selection
                          className="pointer-events-none absolute z-20 outline-2 outline-dashed outline-pink-400"
                          style={{
                            left: `${st.x}%`,
                            top: `${st.y}%`,
                            // 사진만 한 장식은 손잡이가 화면 안에 남도록 테두리를 안쪽에 둔다.
                            width: `${Math.min(st.size, 88)}%`,
                            aspectRatio: `${art.w} / ${art.h}`,
                            transform: `translate(-50%, -50%) rotate(${st.rotate}deg)`,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => removeSticker(st.id)}
                            aria-label="선택한 스티커 삭제"
                            // 오른쪽 위는 도구 막대 자리라 왼쪽 위에 둔다.
                            className="pointer-events-auto absolute left-0 top-0 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                            style={{ scale: 1 / view.scale }}
                          >
                            <span className="flex h-6 w-6 items-center justify-center rounded-full border border-white bg-black text-xs leading-none text-white shadow">✕</span>
                          </button>
                          <button
                            type="button"
                            onPointerDown={(e) => startStickerHandle(e, st)}
                            aria-label="스티커 크기·회전 손잡이"
                            className="pointer-events-auto absolute bottom-0 right-0 flex h-11 w-11 translate-x-1/2 translate-y-1/2 touch-none items-center justify-center"
                            style={{ scale: 1 / view.scale }}
                          >
                            <span className="block h-[18px] w-[18px] rounded-full border-2 border-black bg-white shadow" />
                          </button>
                        </div>
                      );
                    })}
                </div>
                {deleteBtn && selectedText !== null && (
                  <button
                    type="button"
                    onPointerDown={startTextRotate}
                    aria-label="글자 회전 손잡이"
                    className="absolute z-20 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                    style={{ left: deleteBtn.l, top: deleteBtn.y, touchAction: "none" }}
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-full border border-black bg-white text-[11px] font-bold leading-none text-black shadow">↻</span>
                  </button>
                )}
                {deleteBtn && selectedText !== null && (
                  <button
                    type="button"
                    onPointerDown={startTextResize}
                    aria-label="글자 크기 조절 손잡이"
                    className="absolute z-20 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize items-center justify-center"
                    style={{ left: deleteBtn.bx, top: deleteBtn.by, touchAction: "none" }}
                  >
                    <span className="block h-[18px] w-[18px] rounded-full border-2 border-black bg-white shadow" />
                  </button>
                )}
                {deleteBtn &&
                  selectedText !== null &&
                  !texts.find((x) => x.id === selectedText)?.rotate &&
                  (
                    [
                      ["left", "왼쪽", deleteBtn.l, (deleteBtn.y + deleteBtn.by) / 2],
                      ["right", "오른쪽", deleteBtn.bx, (deleteBtn.y + deleteBtn.by) / 2],
                      ["top", "위", (deleteBtn.l + deleteBtn.bx) / 2, deleteBtn.y],
                      ["bottom", "아래", (deleteBtn.l + deleteBtn.bx) / 2, deleteBtn.by],
                    ] as const
                  ).map(([side, label, hx, hy]) => {
                    // 작은 글자에서는 손잡이가 글자 가운데까지 덮어 더블탭이 손잡이에 걸리지 않도록, 눌리는 범위를 글자 크기에 맞춰 줄인다.
                    const tw = deleteBtn.bx - deleteBtn.l;
                    const th = deleteBtn.by - deleteBtn.y;
                    const sideEdge = side === "left" || side === "right";
                    const hitW = sideEdge ? Math.min(36, Math.max(16, tw / 3)) : Math.min(36, Math.max(24, tw * 0.5));
                    const hitH = sideEdge ? Math.min(36, Math.max(24, th * 0.5)) : Math.min(36, Math.max(16, th / 3));
                    return (
                    <button
                      key={side}
                      type="button"
                      // eslint-disable-next-line react-hooks/refs -- 손으로 끌 때만 실행되는 이벤트 핸들러다.
                      onPointerDown={(e) => startTextSide(e, side)}
                      aria-label={`글자 ${label} 손잡이`}
                      className={`absolute z-20 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center ${sideEdge ? "cursor-ew-resize" : "cursor-ns-resize"}`}
                      style={{ left: hx, top: hy, width: hitW, height: hitH, touchAction: "none" }}
                    >
                      <span
                        className={`block flex-none border-2 border-black bg-white shadow ${sideEdge ? "h-[22px] w-[10px]" : "h-[10px] w-[22px]"} rounded-full`}
                      />
                    </button>
                    );
                  })}
                {deleteBtn && selectedText !== null && (
                  <button
                    onClick={() => removeText(selectedText)}
                    aria-label="선택한 텍스트 삭제"
                    className="absolute z-20 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                    style={{ left: deleteBtn.x, top: deleteBtn.y, touchAction: "manipulation" }}
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-full border border-white bg-black text-[11px] leading-none text-white shadow">
                      ✕
                    </span>
                  </button>
                )}
              </div>

              {view.scale > 1 && !drawingOn && (
                <button type="button" onClick={() => setZoomView(NO_ZOOM)} className="absolute left-2 top-2 z-30 h-11 rounded-full bg-black/60 px-4 text-sm font-bold text-white">
                  화면 맞춤 {view.scale.toFixed(1)}×
                </button>
              )}

              {/* 쓸어 넘긴 필터 이름을 잠깐 보여 준다. */}
              {filterToast !== null && (
                <div role="status" className="pointer-events-none absolute inset-x-0 top-1/2 z-20 flex -translate-y-1/2 justify-center">
                  <span className="rounded-full bg-black/60 px-5 py-2 text-lg font-bold text-white">{filterToast}</span>
                </div>
              )}
            </div>

          {/* 사진 아래 가로 도구 줄: 아이콘 위, 이름 아래. 옆으로 밀어서 모두 볼 수 있다. 글자를 입력하거나 그리는 동안에는 숨긴다. */}
          {editingText === null && !drawingOn && (
            <div role="toolbar" aria-label="편집 도구" className="hscroll flex flex-none gap-1 px-2 py-2">
              {TOOLS.filter((t) => t.id !== "match" || match !== null).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-label={label}
                  aria-pressed={id === "text" ? undefined : tab === id}
                  onClick={() => {
                    if (id === "text") {
                      // 패널을 닫고, 사진 위에 새 글자를 만들어 바로 입력한다.
                      setTab(null);
                      addText();
                    } else {
                      if (id === "draw") {
                        setSelectedText(null);
                        setSelectedSticker(null);
                      }
                      setTab((cur) => (cur === id ? null : id));
                    }
                  }}
                  className={`flex h-14 min-w-16 flex-1 flex-none flex-col items-center justify-center gap-1 rounded-xl text-[11px] ${tab === id ? "bg-foreground font-bold text-background" : "text-foreground"}`}
                >
                  <Icon className="h-6 w-6" />
                  <span className="whitespace-nowrap">{label}</span>
                </button>
              ))}
            </div>
          )}

          {tab !== null && editingText === null && (
          <div ref={panelRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t px-4 py-3">
          {tab === "draw" && (
            <div className="flex flex-col gap-2 text-sm">
              <div role="radiogroup" aria-label="펜 종류" className="grid grid-cols-4 gap-1.5">
                {[...PENS, { id: "eraser" as const, label: "지우개" }, { id: "soften" as const, label: "가장자리 부드럽게" }].map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    role="radio"
                    aria-checked={pen === x.id}
                    onClick={() => setPen(x.id)}
                    className={`h-11 whitespace-nowrap rounded-full border text-[13px] font-bold ${x.id === "soften" ? "col-span-3" : ""} ${pen === x.id ? "bg-foreground text-background" : ""}`}
                  >
                    {x.label}
                  </button>
                ))}
              </div>
              {pen !== "eraser" && pen !== "soften" && (
                <div role="group" aria-label="펜 색" className="hscroll flex flex-none gap-2 py-1">
                  {PEN_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`펜 색 ${c}`}
                      aria-pressed={pens[pen].color === c}
                      onClick={() => setPens((all) => ({ ...all, [pen]: { ...all[pen], color: c } }))}
                      className={`h-9 w-9 flex-none rounded-full border ${pens[pen].color === c ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : ""}`}
                      style={{ background: c }}
                    />
                  ))}
                  <label className="relative flex h-9 w-9 flex-none items-center justify-center rounded-full border text-lg font-bold" title="색 직접 고르기">
                    +
                    <input type="color" aria-label="펜 색 직접 고르기" value={pens[pen].color} onChange={(e) => setPens((all) => ({ ...all, [pen]: { ...all[pen], color: e.target.value } }))} className="absolute inset-0 h-full w-full opacity-0" />
                  </label>
                </div>
              )}
              {(() => {
                const width = pen === "eraser" ? eraser : pen === "soften" ? soften.width : pens[pen].width;
                const setWidth = (v: number) =>
                  pen === "eraser" ? setEraser(v) : pen === "soften" ? setSoften((x) => ({ ...x, width: v })) : setPens((all) => ({ ...all, [pen]: { ...all[pen], width: v } }));
                const label = pen === "soften" ? "브러시 크기" : "굵기";
                return (
                  <label className="flex min-h-10 items-center gap-3">
                    <span className="w-14 flex-none">{label}</span>
                    <input type="range" min={pen === "soften" ? 20 : 2} max={pen === "soften" ? 200 : 120} value={width} onChange={(e) => setWidth(Number(e.target.value))} aria-label={label} className="min-w-0 flex-1" />
                    <span data-value="width" className="w-12 flex-none text-right tabular-nums">{width}</span>
                  </label>
                );
              })()}
              {pen === "soften" && (
                <label className="flex min-h-10 items-center gap-3">
                  <span className="w-14 flex-none">강도</span>
                  <input type="range" min={10} max={100} value={soften.strength} onChange={(e) => setSoften((x) => ({ ...x, strength: Number(e.target.value) }))} aria-label="강도" className="min-w-0 flex-1" />
                  <span data-value="strength" className="w-12 flex-none text-right tabular-nums">{soften.strength}%</span>
                </label>
              )}
              {pen !== "eraser" && pen !== "soften" && (
                <label className="flex min-h-10 items-center gap-3">
                  <span className="w-14 flex-none">불투명도</span>
                  <input type="range" min={10} max={100} value={pens[pen].opacity} onChange={(e) => setPens((all) => ({ ...all, [pen]: { ...all[pen], opacity: Number(e.target.value) } }))} aria-label="불투명도" className="min-w-0 flex-1" />
                  <span data-value="opacity" className="w-12 flex-none text-right tabular-nums">{pens[pen].opacity}%</span>
                </label>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!drawing.strokes.length}
                  onClick={() => setDrawing((d) => ({ strokes: d.strokes.slice(0, -1), redo: [d.strokes.at(-1)!, ...d.redo] }))}
                  className="h-11 flex-1 rounded-full border font-bold disabled:opacity-40"
                >
                  실행 취소
                </button>
                <button
                  type="button"
                  disabled={!drawing.redo.length}
                  onClick={() => setDrawing((d) => ({ strokes: [...d.strokes, d.redo[0]], redo: d.redo.slice(1) }))}
                  className="h-11 flex-1 rounded-full border font-bold disabled:opacity-40"
                >
                  다시 실행
                </button>
                <button type="button" disabled={view.scale === 1} onClick={() => setZoomView(NO_ZOOM)} className="h-11 flex-1 rounded-full border font-bold disabled:opacity-40">
                  화면 맞춤
                </button>
                <button type="button" onClick={() => setTab(null)} className="h-11 flex-1 rounded-full bg-foreground font-bold text-background">
                  완료
                </button>
              </div>
              <p className="text-xs text-zinc-500">한 손가락으로 그리고, 두 손가락으로 확대·이동해요.</p>
            </div>
          )}

          {tab === "sticker" && (
            <div className="flex flex-col gap-3 text-sm">
              {(() => {
                const st = stickers.find((x) => x.id === selectedSticker);
                if (!st) return null;
                return (
                  <>
                    {st.cutout && (
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            ["outline", "흰 테두리"],
                            ["shadow", "그림자"],
                          ] as const
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            aria-pressed={st.cutout![key]}
                            onClick={() => void restyleCutout(st, key === "outline" ? !st.cutout!.outline : st.cutout!.outline, key === "shadow" ? !st.cutout!.shadow : st.cutout!.shadow)}
                            className={`h-11 border font-bold ${st.cutout![key] ? "bg-foreground text-background" : ""}`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                    {isCloud(st.art) && st.photo && (
                      <>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            aria-pressed={adjustingCloud === st.id}
                            onClick={() => setAdjustingCloud((v) => (v === st.id ? null : st.id))}
                            className={`h-11 border font-bold ${adjustingCloud === st.id ? "bg-foreground text-background" : ""}`}
                          >
                            {adjustingCloud === st.id ? "위치 조정 완료" : "사진 위치 조정"}
                          </button>
                          <button type="button" onClick={() => setPicking(st.id)} className="h-11 border font-bold">
                            사진 교체
                          </button>
                        </div>
                        {adjustingCloud === st.id && (
                          <>
                            <p className="text-xs text-zinc-500">구름 안을 끌면 사진만 움직여요. 두 손가락이나 아래 막대로 확대해요.</p>
                            <label className="flex items-center gap-3">
                              <span className="w-16 flex-none">사진 확대</span>
                              <input
                                type="range"
                                min={1}
                                max={CLOUD_ZOOM_MAX}
                                step={0.05}
                                value={st.photo.zoom}
                                onChange={(e) => updateSticker(st.id, { photo: moveCloudPhoto(st.photo!, 0, 0, Number(e.target.value) / st.photo!.zoom) })}
                                aria-label="구름 안 사진 확대"
                                className="min-w-0 flex-1"
                              />
                            </label>
                          </>
                        )}
                        <label className="flex min-h-11 items-center gap-2">
                          <input type="checkbox" checked={Boolean(st.tail)} onChange={(e) => updateSticker(st.id, { tail: e.target.checked })} className="h-5 w-5" />
                          생각 말풍선 꼬리
                        </label>
                        {st.tail && (
                          <label className="flex items-center gap-3">
                            <span className="w-16 flex-none">꼬리 위치</span>
                            <input type="range" min={0} max={359} value={st.tailAngle ?? TAIL_DOWN} onChange={(e) => updateSticker(st.id, { tailAngle: Number(e.target.value) })} aria-label="꼬리 위치" className="min-w-0 flex-1" />
                          </label>
                        )}
                      </>
                    )}
                    {(kindOf(st.art) === "shape" || kindOf(st.art) === "frame") && !st.cutout && !isCloud(st.art) && (
                      <div role="group" aria-label="색" className="flex items-center gap-2">
                        <span className="w-10 flex-none">색</span>
                        {SHAPE_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            aria-label={`색 ${c}`}
                            aria-pressed={st.color === c}
                            onClick={() => updateSticker(st.id, { color: c })}
                            className={`h-9 w-9 flex-none rounded-full border ${st.color === c ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : ""}`}
                            style={{ background: c }}
                          />
                        ))}
                      </div>
                    )}
                    <label className="flex items-center gap-3">
                      <span className="w-10 flex-none">크기</span>
                      <input type="range" min={STICKER_SIZE_MIN} max={STICKER_SIZE_MAX} value={st.size} onChange={(e) => updateSticker(st.id, { size: Number(e.target.value) })} aria-label="스티커 크기" className="min-w-0 flex-1" />
                    </label>
                    <label className="flex items-center gap-3">
                      <span className="w-10 flex-none">회전</span>
                      <input type="range" min={-180} max={180} value={((Math.round(st.rotate) + 540) % 360) - 180} onChange={(e) => updateSticker(st.id, { rotate: Number(e.target.value) })} aria-label="스티커 회전" className="min-w-0 flex-1" />
                    </label>
                    <button type="button" onClick={() => removeSticker(st.id)} className="h-11 border font-bold">
                      {isCloud(st.art) ? "삭제" : "선택한 스티커 삭제"}
                    </button>
                  </>
                );
              })()}
              <button type="button" onClick={() => setCutting(true)} className="h-11 flex-none rounded-full bg-foreground font-bold text-background">
                사진 추가하기
              </button>
              <div role="tablist" aria-label="스티커 종류" className="flex gap-2">
                {(
                  [
                    ["pixel", "픽셀"],
                    ["shape", "도형"],
                    ["frame", "프레임"],
                    ["face", "표정"],
                    ["item", "소품"],
                    ["cream", "크림"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={stickerKind === id}
                    onClick={() => setStickerKind(id)}
                    className={`h-11 flex-1 whitespace-nowrap rounded-full border text-[13px] font-bold ${stickerKind === id ? "bg-foreground text-background" : ""}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div
                // 표정·소품은 개수가 많아 여러 줄로 모두 보여 준다.
                className={stickerKind === "face" || stickerKind === "cream" ? "grid grid-cols-3 gap-2" : stickerKind === "item" ? "grid grid-cols-4 gap-2" : "hscroll flex gap-2 pb-1"}
              >
                {CATALOG[stickerKind].map((c) => (
                  <button
                    key={c.art}
                    type="button"
                    onClick={() => addSticker(c.art)}
                    aria-label={`${c.label} 붙이기`}
                    title={c.label}
                    className={`flex flex-none items-center justify-center rounded-[12px] border p-2 ${stickerKind === "face" ? "h-12 bg-white" : "h-16 bg-[#8a8a8a]"} ${stickerKind === "face" || stickerKind === "item" || stickerKind === "cream" ? "w-full" : "w-16"}`}
                  >
                    {stickerKind === "face" || stickerKind === "item" || stickerKind === "cream" ? (
                      <span className="flex h-full w-full items-center justify-center [&>*]:max-h-full [&>*]:max-w-full">
                        <StickerArt art={c.art} color="#ffffff" aspect={3 / 4} />
                      </span>
                    ) : (
                    <span className="block max-h-full w-full" style={isCloud(c.art) ? { aspectRatio: "100 / 66", width: "100%" } : { aspectRatio: stickerKind === "frame" ? "3 / 4" : "1", width: stickerKind === "frame" ? "36px" : "100%" }}>
                      {isCloud(c.art) ? <CloudArt tail /> : <StickerArt art={c.art} color={stickerKind === "shape" ? SHAPE_COLORS[0] : "#ffffff"} aspect={3 / 4} />}
                    </span>
                    )}
                  </button>
                ))}
              </div>
              {stickerKind === "cream" && <SpaceSlider value={space} onChange={setSpace} />}
              {selectedSticker === null && <p className="text-xs text-zinc-500">도안을 누르면 사진에 붙어요. 붙인 것을 눌러 옮기고, 두 손가락이나 손잡이로 크기·방향을 바꿔요.</p>}
            </div>
          )}

          {tab === "layout" && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <span className="w-16 flex-none text-[13px] font-bold">테두리 색</span>
                <button
                  type="button"
                  aria-pressed={!border.on}
                  onClick={() => setBorder((b) => ({ ...b, on: false }))}
                  className={`h-11 flex-1 text-sm font-bold ${!border.on ? "bg-sel text-sel-ink" : ""}`}
                  style={{ border: !border.on ? "3px solid var(--foreground)" : "1px solid var(--foreground)" }}
                >
                  없음
                </button>
                {(
                  [
                    ["#ffffff", "흰색", "bg-white text-[#0a0a0a]"],
                    ["#0a0a0a", "검정", "bg-[#0a0a0a] text-white"],
                  ] as const
                ).map(([color, label, look]) => {
                  const on = border.on && border.color.toLowerCase() === color;
                  return (
                    <button
                      key={color}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setBorder((b) => ({ ...b, on: true, color }))}
                      className={`h-11 flex-1 text-sm font-bold ${look}`}
                      style={{ border: on ? "3px solid var(--foreground)" : "1px solid var(--foreground)" }}
                    >
                      {label}
                    </button>
                  );
                })}
                {/* 원하는 색을 직접 고른다. 고르는 즉시 테두리가 켜지고 사진에 반영된다. */}
                <label
                  className="relative flex h-11 w-11 flex-none cursor-pointer items-center justify-center"
                  style={{
                    border:
                      border.on && !["#ffffff", "#0a0a0a"].includes(border.color.toLowerCase())
                        ? "3px solid var(--foreground)"
                        : "1px solid var(--foreground)",
                    background: border.color,
                  }}
                  title="테두리 색 직접 고르기"
                >
                  <input
                    type="color"
                    value={border.color}
                    onChange={(e) => setBorder((b) => ({ ...b, on: true, color: e.target.value }))}
                    aria-label="테두리 색 직접 고르기"
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                  <span aria-hidden className="text-lg font-bold" style={{ color: outlineColorOf(border.color) }}>
                    +
                  </span>
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <span className="w-16 flex-none text-[13px] font-bold">테두리 두께</span>
                <input
                  type="range"
                  min={BORDER_THICKNESS_MIN}
                  max={BORDER_THICKNESS_MAX}
                  step={0.2}
                  value={border.thickness}
                  onChange={(e) => setBorder((b) => ({ ...b, on: true, thickness: Number(e.target.value) }))}
                  aria-label="테두리 두께"
                  className="min-w-0 flex-1"
                />
                <span className="w-8 flex-none text-right tabular-nums">{Number(border.thickness.toFixed(1))}</span>
              </label>
            </div>
          )}

          {tab === "filter" && (
            <div className="flex flex-col gap-3 text-sm">
              <div className="flex flex-col gap-2 border-b pb-3">
                <button
                  type="button"
                  aria-pressed={fisheye.on}
                  onClick={() => setFisheye((f) => ({ ...f, on: !f.on }))}
                  className={`h-11 rounded-full border font-bold ${fisheye.on ? "bg-foreground text-background" : ""}`}
                >
                  어안
                </button>
                {fisheye.on && (
                  <>
                    <label className="flex min-h-10 items-center gap-3">
                      <span className="w-16 flex-none">왜곡 강도</span>
                      <input type="range" min={0} max={100} value={fisheye.strength} onChange={(e) => setFisheye((f) => ({ ...f, strength: Number(e.target.value) }))} aria-label="왜곡 강도" className="min-w-0 flex-1" />
                      <span className="w-10 text-right tabular-nums">{fisheye.strength}</span>
                    </label>
                    <label className="flex min-h-10 items-center gap-2">
                      <input type="checkbox" checked={fisheye.frame} onChange={(e) => setFisheye((f) => ({ ...f, frame: e.target.checked }))} className="h-5 w-5" />
                      검은 원형 프레임
                    </label>
                  </>
                )}
              </div>
              <div className={decorate ? "hidden" : "flex gap-2"}>
                {(["big", "small"] as Slot[]).map((sl) => (
                  <button
                    key={sl}
                    onClick={() => setEditSlot(sl)}
                    className={`flex-1 rounded-lg border py-1 ${
                      editSlot === sl ? "border-pink-500 bg-sel text-sel-ink" : ""
                    }`}
                  >
                    {SLOT_LABEL[sl]}
                  </button>
                ))}
              </div>
              <div className="hscroll flex gap-2.5 pb-1">
                {FILTERS.map((f) => {
                  const on = filters[editSlot] === f.id;
                  return (
                    <button
                      key={f.id}
                      onClick={() => setFilters((p) => ({ ...p, [editSlot]: f.id }))}
                      aria-pressed={on}
                      className="flex w-14 shrink-0 flex-col items-center gap-[5px] border-0 text-xs"
                      style={{ color: on ? "var(--foreground)" : "var(--gray-text)" }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photos[editSlot]!}
                        alt=""
                        className="block h-[52px] w-[52px] object-cover"
                        style={{ filter: f.effect || undefined, border: on ? "3px solid var(--foreground)" : "1px solid var(--gray-line)" }}
                      />
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "match" && match && (
            <div className="flex flex-col gap-3 text-sm">
              <p className="font-bold">AI 색감 매칭</p>
              <p style={{ color: "var(--gray-text)" }}>
                두 사진을 따로 분석해서 {SLOT_NAME[match.report.reference]}을 기준으로 {SLOT_NAME[match.report.reference === "big" ? "small" : "big"]}의 색감을 맞췄어요. {match.report.referenceReason}
              </p>
              <ul className="flex flex-col gap-1">
                {match.report.facts.map((f) => (
                  <li key={f.slot}>
                    <b>{SLOT_NAME[f.slot]}</b>
                    <span style={{ color: "var(--gray-text)" }}> · {f.text}</span>
                  </li>
                ))}
              </ul>
              <p>
                {match.report.slots.filter((x) => !x.unchanged).map((x) => `${SLOT_NAME[x.slot]}: ${x.changes.join(", ") || "미세 조정"}`).join(" / ")}
                <span className="block text-xs" style={{ color: "var(--gray-text)" }}>
                  피부색 영역은 절반만 보정했어요.
                </span>
              </p>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="보정 전후 비교">
                {([false, true] as const).map((on) => (
                  <button
                    key={String(on)}
                    type="button"
                    aria-pressed={match.on === on}
                    onClick={() => {
                      setPhotos(on ? match.after : match.before);
                      setMatch({ ...match, on });
                    }}
                    className={`h-11 rounded-full border font-bold ${match.on === on ? "bg-foreground text-background" : ""}`}
                  >
                    {on ? "보정 후" : "보정 전"}
                  </button>
                ))}
              </div>
              <p className="text-xs" style={{ color: "var(--gray-text)" }}>
                보정 전으로 두면 저장·게시도 보정 전 사진으로 돼요. 사진은 기기 밖으로 나가지 않아요.
              </p>
            </div>
          )}

          {tab === "adjust" && (
            <div className="flex flex-col gap-3 text-sm">
              <div className={decorate ? "hidden" : "flex gap-2"}>
                {(["big", "small"] as Slot[]).map((sl) => (
                  <button
                    key={sl}
                    onClick={() => setEditSlot(sl)}
                    className={`flex-1 rounded-lg border py-1 ${
                      editSlot === sl ? "border-pink-500 bg-sel text-sel-ink" : ""
                    }`}
                  >
                    {SLOT_LABEL[sl]}
                  </button>
                ))}
              </div>
              {(
                [
                  ["brightness", "밝기"],
                  ["contrast", "대비"],
                  ["saturate", "채도"],
                ] as [keyof Adjust, string][]
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-3">
                  <span className="w-10">{label}</span>
                  <input
                    type="range"
                    min={50}
                    max={150}
                    value={adjust[editSlot][key]}
                    onChange={(e) =>
                      setAdjust((a) => ({
                        ...a,
                        [editSlot]: { ...a[editSlot], [key]: Number(e.target.value) },
                      }))
                    }
                    className="flex-1"
                  />
                </label>
              ))}
              <button
                onClick={() => setAdjust((a) => ({ ...a, [editSlot]: NO_ADJUST }))}
                className="self-end text-zinc-500 underline"
              >
                초기화
              </button>
            </div>
          )}

          {tab === "size" && (
            <div className="flex flex-col gap-3 text-sm">
              <div className={decorate ? "hidden" : "flex gap-2"}>
                {(["big", "small"] as Slot[]).map((sl) => (
                  <button
                    key={sl}
                    onClick={() => setEditSlot(sl)}
                    className={`flex-1 rounded-lg border py-1 ${
                      editSlot === sl ? "border-pink-500 bg-sel text-sel-ink" : ""
                    }`}
                  >
                    {SLOT_LABEL[sl]}
                  </button>
                ))}
              </div>
              <div role="radiogroup" aria-label="크기 조절 방식" className="flex gap-2">
                {(
                  [
                    [false, "비율 유지"],
                    [true, "자유 조절"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={label}
                    type="button"
                    role="radio"
                    aria-checked={freeSize === v}
                    onClick={() => setFreeSize(v)}
                    className={`h-11 flex-1 rounded-full border font-bold ${freeSize === v ? "bg-foreground text-background" : ""}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {freeSize ? (
                (
                  [
                    ["x", "가로"],
                    ["y", "세로"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-3">
                    <span className="w-10">{label}</span>
                    <input
                      type="range"
                      min={STRETCH_MIN}
                      max={STRETCH_MAX}
                      step={0.01}
                      value={stretch[editSlot][key]}
                      aria-label={`${decorate ? "사진" : SLOT_LABEL[editSlot]} ${label}`}
                      onChange={(e) => setStretch((v) => ({ ...v, [editSlot]: { ...v[editSlot], [key]: Number(e.target.value) } }))}
                      className="flex-1"
                    />
                    <span className="w-12 text-right tabular-nums">{Math.round(stretch[editSlot][key] * 100)}%</span>
                  </label>
                ))
              ) : (
                <label className="flex items-center gap-3">
                  <span className="w-10">크기</span>
                  <input
                    type="range"
                    min={editSlot === "big" ? ZOOM_ONLY_MIN : XFORM_SCALE_MIN}
                    max={XFORM_SCALE_MAX}
                    step={0.05}
                    value={Math.min(Math.max(xform[editSlot].sx, editSlot === "big" ? ZOOM_ONLY_MIN : XFORM_SCALE_MIN), XFORM_SCALE_MAX)}
                    aria-label={`${SLOT_LABEL[editSlot]} 크기`}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setXform((x) => ({ ...x, [editSlot]: { ...x[editSlot], sx: v, sy: v } }));
                    }}
                    className="flex-1"
                  />
                  <span className="w-12 text-right tabular-nums">{xform[editSlot].sx.toFixed(2)}×</span>
                </label>
              )}
              <SpaceSlider value={space} onChange={setSpace} />
              <button
                type="button"
                onClick={() => {
                  setXform((x) => ({ ...x, [editSlot]: NO_XFORM }));
                  setStretch((v) => ({ ...v, [editSlot]: NO_STRETCH }));
                  setSpace(0);
                }}
                className="self-end text-zinc-500 underline"
              >
                초기화
              </button>
            </div>
          )}

          {tab === "crop" && (
            <div className="flex flex-col gap-3 text-sm">
              <div className={decorate ? "hidden" : "flex gap-2"}>
                {(["big", "small"] as Slot[]).map((sl) => (
                  <button
                    key={sl}
                    onClick={() => setEditSlot(sl)}
                    className={`flex-1 rounded-lg border py-1 ${
                      editSlot === sl ? "border-pink-500 bg-sel text-sel-ink" : ""
                    }`}
                  >
                    {SLOT_LABEL[sl]}
                  </button>
                ))}
              </div>
              {editSlot === "small" ? (
                <>
                  <span className="text-xs text-zinc-500">자르는 비율</span>
                  <div className="hscroll flex gap-2 pb-1">
                    {CROP_RATIOS.map((r) => (
                      <button
                        key={r.label}
                        onClick={() => setSmallAspect(r.aspect)}
                        aria-pressed={Math.abs(smallAspect - r.aspect) < 0.01}
                        className={`h-11 shrink-0 border px-4 ${
                          Math.abs(smallAspect - r.aspect) < 0.01 ? "border-pink-500 bg-sel text-sel-ink" : ""
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-xs text-zinc-500">{decorate ? "사진" : "큰 사진"}은 틀 비율로 잘려요. 두 손가락으로 확대하고, 밀어서 보이는 부분을 맞춰 주세요.</p>
              )}
              <p className="text-xs text-zinc-500">사진을 밀거나 확대해 틀 안에 들어올 부분을 정하면 틀 밖은 잘려요.</p>
              <button
                onClick={() => setXform((x) => ({ ...x, [editSlot]: NO_XFORM }))}
                className="self-end text-zinc-500 underline"
              >
                크기·위치 초기화
              </button>
            </div>
          )}

          {tab === "save" && (
            <div className="flex flex-col gap-3 text-sm">
              <div className="flex items-center gap-2">
                <span className="w-16">저장 형식</span>
                {(["jpg", "png"] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setFormat(f)}
                    className={`rounded-none border px-3 py-1 uppercase ${
                      format === f ? "border-pink-500 bg-sel text-sel-ink" : ""
                    }`}
                  >
                    {f}
                  </button>
                ))}
                <span className="text-xs text-zinc-500">
                  {EXPORT_WIDTH}×{Math.round(EXPORT_WIDTH / stageAspect)}
                </span>
              </div>
              <button
                onClick={saveEdited}
                disabled={saving}
                className="rounded-none bg-pink-500 py-3 font-medium text-background disabled:opacity-50"
              >
                {saving ? "저장하는 중..." : "편집본 저장"}
              </button>
              {decorate ? (
                <p className="text-xs text-zinc-500">원본 사진은 그대로 두고 편집본을 따로 저장해요.</p>
              ) : (
                <button onClick={saveOriginals} className="rounded-none border py-2">
                  원본 사진 2장 저장
                </button>
              )}
              {saveError && <p className="text-red-500">{saveError}</p>}
            </div>
          )}
          </div>
          )}

          {/* 글자를 입력하는 동안 키보드 바로 위에 붙는 조절 줄: 글꼴 · 색 · 크기 · 윤곽선. 바꾸면 사진 위 글자에 바로 보인다. */}
          {editingItem && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-40 flex flex-col justify-end" style={{ height: keyboardOn ? vvHeight : "100%" }}>
              <TextControls
                item={editingItem}
                boxRef={textControlsRef}
                onChange={(patch) => updateText(editingItem.id, patch)}
                onRefocus={refocusText}
              />
            </div>
          )}
        </div>
      )}
      {editing && cutting && <CutoutMaker onAdd={addCutout} onClose={() => setCutting(false)} />}
      {editing && picking !== null && (
        <div role="dialog" aria-label="구름에 넣을 사진" className="fixed inset-0 z-30 overflow-y-auto bg-background px-4 pb-8">
          <div className="mx-auto max-w-md">
            <div className="flex h-16 items-center justify-between">
              <h2 className="text-lg font-extrabold">구름에 넣을 사진</h2>
              <button type="button" onClick={() => setPicking(null)} className="h-11 px-3 font-bold">
                닫기
              </button>
            </div>
            <PhotoPicker onPick={placeCloudPhoto} />
          </div>
        </div>
      )}
      {editing && postBlob && !target && (
        <PostScreen blob={postBlob} takenAt={decorate ? decorate.takenAt : shotAt} onBack={() => setPostBlob(null)} onPosted={decorate?.onPosted} />
      )}
      {editing && postBlob && target && (
        <SendScreen
          blob={postBlob}
          target={target}
          onBack={() => setPostBlob(null)}
          onSent={() => {
            // 보낸 뒤에는 촬영 화면을 비우고 그 친구의 대화로 돌아간다.
            setPostBlob(null);
            retake("big");
            retake("small");
            router.replace(`/exchange/chat/${target.friendId}`);
          }}
        />
      )}
    </section>
  );
}

// 사진을 아래로 내려 위쪽에 흰 여백을 만든다(크림처럼 머리 위에 올릴 자리).
function SpaceSlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <span className="w-16 flex-none">사진 내리기</span>
      <input type="range" min={0} max={SPACE_MAX} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label="사진 내리기" className="min-w-0 flex-1" />
      <span className="w-12 text-right tabular-nums">{value}%</span>
    </label>
  );
}

// 글자를 입력하는 동안 키보드 바로 위에 붙는 조절 줄. 글꼴·색·크기·윤곽선을 바꾸면 사진 위 글자에 바로 보인다.
// 줄을 눌러도 입력창의 포커스(키보드)가 빠지지 않도록 기본 동작을 막고, 포커스가 옮겨 가면 되돌린다.
function TextControls({
  item: t,
  boxRef,
  onChange,
  onRefocus,
}: {
  item: TextItem;
  boxRef: React.RefObject<HTMLDivElement | null>;
  onChange: (patch: Partial<TextItem>) => void;
  onRefocus: () => void;
}) {
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  const rainbow = "conic-gradient(red, yellow, lime, aqua, blue, magenta, red)";
  const swatches = (current: string, key: "color" | "outlineColor", name: string) =>
    TEXT_COLORS.map((c) => (
      <button
        key={c}
        type="button"
        onMouseDown={keepFocus}
        onClick={() => {
          onChange({ [key]: c });
          onRefocus();
        }}
        aria-label={`${name} ${c}`}
        aria-pressed={current.toLowerCase() === c}
        className={`h-8 w-8 flex-none rounded-full border ${current.toLowerCase() === c ? "ring-2 ring-foreground ring-offset-2" : ""}`}
        style={{ background: c }}
      />
    ));
  const picker = (value: string, key: "color" | "outlineColor", name: string) => (
    <label className="relative flex h-8 w-8 flex-none cursor-pointer items-center justify-center overflow-hidden rounded-full border" title={`${name} 직접 고르기`} style={{ background: rainbow }}>
      <input
        type="color"
        aria-label={`${name} 직접 고르기`}
        value={value}
        onChange={(e) => onChange({ [key]: e.target.value })}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </label>
  );
  return (
    <div
      ref={boxRef}
      data-text-controls
      className="pointer-events-auto flex-none border-t bg-background px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2"
      onPointerUp={onRefocus}
    >
      <div role="radiogroup" aria-label="글꼴" className="hscroll flex gap-2 pb-2">
        {FONTS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="radio"
            aria-checked={t.font === f.id}
            onMouseDown={keepFocus}
            onClick={() => {
              onChange({ font: f.id });
              onRefocus();
            }}
            className={`h-9 flex-none whitespace-nowrap border px-3 text-sm ${t.font === f.id ? "border-foreground bg-foreground text-background" : ""}`}
            style={{ fontFamily: fontCss(f.id) }}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <div role="group" aria-label="글자 색" className="flex flex-none items-center gap-2">
          {swatches(t.color, "color", "글자 색")}
          {picker(t.color, "color", "글자 색")}
        </div>
        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs">
          <span className="flex-none">크기</span>
          <input
            type="range"
            min={TEXT_SIZE_MIN}
            max={TEXT_SIZE_MAX}
            value={t.size}
            onChange={(e) => onChange({ size: Number(e.target.value) })}
            aria-label="글자 크기"
            className="min-w-0 flex-1"
          />
        </label>
        <button
          type="button"
          aria-pressed={t.outline}
          onMouseDown={keepFocus}
          onClick={() => {
            onChange({ outline: !t.outline });
            onRefocus();
          }}
          className={`h-9 flex-none border px-3 text-sm font-bold ${t.outline ? "border-foreground bg-foreground text-background" : ""}`}
        >
          윤곽선
        </button>
      </div>
      {t.outline && (
        <div role="group" aria-label="윤곽선 색" className="mt-2 flex items-center gap-2">
          <span className="flex-none text-xs">윤곽색</span>
          {swatches(t.outlineColor, "outlineColor", "윤곽선 색")}
          {picker(t.outlineColor, "outlineColor", "윤곽선 색")}
        </div>
      )}
    </div>
  );
}
