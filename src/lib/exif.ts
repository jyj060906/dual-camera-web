// 앨범 사진(JPEG)에 적힌 촬영 시각을 읽는다. 없거나 읽을 수 없으면 null(그때는 저장일이 기준이 된다).
export async function exifTakenAt(file: Blob): Promise<string | null> {
  try {
    const view = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
    if (view.getUint16(0) !== 0xffd8) return null;
    for (let at = 2; at + 4 <= view.byteLength; ) {
      const marker = view.getUint16(at);
      const size = view.getUint16(at + 2);
      if (marker === 0xffe1 && view.getUint32(at + 4) === 0x45786966) return fromTiff(view, at + 10);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null;
      at += 2 + size;
    }
    return null;
  } catch {
    return null;
  }
}

function fromTiff(view: DataView, base: number): string | null {
  const le = view.getUint16(base) === 0x4949;
  const u16 = (o: number) => view.getUint16(base + o, le);
  const u32 = (o: number) => view.getUint32(base + o, le);
  const entry = (ifd: number, tag: number) => {
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (u16(e) === tag) return e;
    }
    return null;
  };
  const text = (ifd: number, tag: number) => {
    const e = entry(ifd, tag);
    if (e === null) return null;
    const count = u32(e + 4);
    const at = count > 4 ? u32(e + 8) : e + 8;
    let s = "";
    for (let i = 0; i < count - 1; i++) s += String.fromCharCode(view.getUint8(base + at + i));
    return s;
  };
  const sub = entry(u32(4), 0x8769); // Exif IFD
  if (sub === null) return null;
  const exif = u32(sub + 8);
  const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(text(exif, 0x9003) ?? "");
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  // 시간대가 함께 적혀 있으면 그대로 쓰고, 없으면 이 기기의 시간대로 본다.
  const zone = text(exif, 0x9011);
  const date = zone && /^[+-]\d\d:\d\d$/.test(zone) ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${zone}`) : new Date(y, mo - 1, d, h, mi, s);
  return y > 1970 && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}
