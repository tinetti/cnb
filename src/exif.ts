// GPS from a JPEG's EXIF block. JPEG only: anything else, or any malformed byte, gives null.
export function gps(bytes: Uint8Array): { lat: number; lng: number } | null {
  try {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (v.getUint16(0) !== 0xffd8) return null;
    for (let o = 2; v.getUint8(o) === 0xff && v.getUint8(o + 1) !== 0xda; o += 2 + v.getUint16(o + 2)) {
      if (v.getUint8(o + 1) === 0xe1 && v.getUint32(o + 4) === 0x45786966) return tiff(new DataView(bytes.buffer, bytes.byteOffset + o + 10, v.getUint16(o + 2) - 8));
    }
  } catch {}
  return null;
}

function tiff(t: DataView): { lat: number; lng: number } | null {
  const le = t.getUint16(0) === 0x4949;
  const u16 = (o: number) => t.getUint16(o, le), u32 = (o: number) => t.getUint32(o, le);
  const tags = (ifd: number) => new Map(Array.from({ length: u16(ifd) }, (_, i) => [u16(ifd + 2 + i * 12), ifd + 2 + i * 12 + 8] as const));
  const gpsIfd = tags(u32(4)).get(0x8825);
  if (gpsIfd === undefined) return null;
  const g = tags(u32(gpsIfd));
  const coord = (refTag: number, tag: number, neg: string) => {
    const ref = g.get(refTag), at = g.get(tag);
    if (ref === undefined || at === undefined) return NaN;
    const [d, m, s] = [0, 1, 2].map((i) => u32(u32(at) + i * 8) / u32(u32(at) + i * 8 + 4));
    return (String.fromCharCode(t.getUint8(ref)) === neg ? -1 : 1) * (d + m / 60 + s / 3600);
  };
  const lat = coord(1, 2, "S"), lng = coord(3, 4, "W");
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
