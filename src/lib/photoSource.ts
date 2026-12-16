// 꾸미기에 쓸 사진(내 게시물·기기 앨범)을 화면과 canvas에서 같이 쓸 수 있는 data URL로 만든다.
import { exifTakenAt } from "./exif";

export type PickedPhoto = { src: string; ratio: number; takenAt: string | null };

const MAX_SIDE = 1600;

export async function photoFromBlob(blob: Blob): Promise<PickedPhoto> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("이 사진은 열 수 없어요. 다른 사진을 골라 주세요."));
      img.src = url;
    });
    // 큰 사진은 줄여서 쓴다(원본 파일은 건드리지 않는다). <img>로 그리면 촬영 방향(EXIF)이 반영된다.
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * k);
    canvas.height = Math.round(img.naturalHeight * k);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { src: canvas.toDataURL("image/jpeg", 0.92), ratio: canvas.width / canvas.height, takenAt: await exifTakenAt(blob) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// takenAt: 내 게시물에서 고르면 그 게시물의 촬영 시각(없으면 저장일)을 이어받는다.
export async function photoFromUrl(url: string, takenAt: string): Promise<PickedPhoto> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("사진을 불러오지 못했어요.");
  return { ...(await photoFromBlob(await res.blob())), takenAt };
}
