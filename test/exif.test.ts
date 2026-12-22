import { describe, expect, it } from "vitest";
import { gps } from "../src/exif";
import { gpsJpeg } from "./helpers";

describe("gps", () => {
  it("reads coordinates from a JPEG", () => {
    const at = gps(gpsJpeg(36.5844, -121.7534))!;
    expect(at.lat).toBeCloseTo(36.5844, 4);
    expect(at.lng).toBeCloseTo(-121.7534, 4);
    expect(gps(gpsJpeg(-33.86, 151.21))).toEqual({ lat: expect.closeTo(-33.86, 4), lng: expect.closeTo(151.21, 4) });
  });

  it("returns null without usable GPS", () => {
    expect(gps(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
    expect(gps(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(gps(gpsJpeg(36.5, -121.7).slice(0, 60))).toBeNull();
    expect(gps(new Uint8Array())).toBeNull();
  });
});
