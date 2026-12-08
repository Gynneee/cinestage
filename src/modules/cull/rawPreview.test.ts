import { describe, expect, it } from "vitest";
import { extractLargestJpeg } from "./rawPreview";

function makeSyntheticJpeg(
  entropyBytes: number[],
  opts: { sofMarker?: number; precision?: number; width?: number; height?: number; comps?: number } = {},
): Uint8Array {
  const sof = opts.sofMarker ?? 0xc0; // SOF0 baseline by default
  const prec = opts.precision ?? 8;
  const w = opts.width ?? 1600;
  const h = opts.height ?? 1066;
  const comps = opts.comps ?? 3;
  // SOI + APP0 + SOF (len = 8 + 3*comps, here simplified to 8 for header check) + SOS + entropy + EOI
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
    0xff, sof, 0x00, 0x08, prec, (h >> 8) & 0xff, h & 0xff, (w >> 8) & 0xff, w & 0xff, comps,
    0xff, 0xda, 0x00, 0x04, 0x00, 0x00,
    ...entropyBytes,
    0xff, 0xd9,
  ]);
}

describe("rawPreview.extractLargestJpeg", () => {
  it("picks the largest 8-bit baseline JPEG and skips huge 14-bit SOF3 lossless RAW strips (Canon CR2/DNG)", () => {
    const thumb = makeSyntheticJpeg([1, 2, 3, 4, 5, 6, 7, 8], { width: 160, height: 120 });
    const preview = makeSyntheticJpeg(
      [0x11, 0x22, 0xff, 0x00, 0x33, 0x44, 0xff, 0xd0, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb, 0xcc],
      { width: 2400, height: 1600 },
    );
    // Huge 14-bit Lossless JPEG (SOF3 = 0xC3) like Canon CR2 sensor data — must be skipped!
    const rawSensorStrip = makeSyntheticJpeg(new Array(200).fill(0x42), {
      sofMarker: 0xc3,
      precision: 14,
      width: 6000,
      height: 4000,
      comps: 4,
    });
    const junk = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 0xff, 0xd8, 0x00]);

    const combined = new Uint8Array(junk.length + thumb.length + 10 + preview.length + 10 + rawSensorStrip.length);
    let offset = 0;
    combined.set(junk, offset);
    offset += junk.length;
    combined.set(thumb, offset);
    offset += thumb.length + 10;
    combined.set(preview, offset);
    offset += preview.length + 10;
    combined.set(rawSensorStrip, offset);

    const extracted = extractLargestJpeg(combined);
    expect(extracted).not.toBeNull();
    expect(extracted!.length).toBe(preview.length);
    expect(extracted![0]).toBe(0xff);
    expect(extracted![1]).toBe(0xd8);
    expect(extracted![extracted!.length - 2]).toBe(0xff);
    expect(extracted![extracted!.length - 1]).toBe(0xd9);
  });

  it("returns null when no decodable JPEG exists", () => {
    expect(extractLargestJpeg(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toBeNull();
    const onlyRaw = makeSyntheticJpeg([1, 2, 3, 4], { sofMarker: 0xc3, precision: 14 });
    expect(extractLargestJpeg(onlyRaw)).toBeNull();
  });
});
