/**
 * Extract the largest browser-decodable embedded JPEG preview from a RAW camera file buffer
 * (Canon CR2/CR3, Sony ARW, Nikon NEF, Fuji RAF, Olympus ORF, Panasonic RW2, DNG, etc.).
 *
 * Critical detail: Canon CR2 and compressed DNG files store their 12/14-bit RAW sensor data
 * inside a Lossless JPEG container (SOF3 = 0xFFC3, often starting with FF D8 FF C4).
 * That sensor stream is much larger than the embedded preview, but browsers CANNOT decode SOF3
 * or >8-bit JPEGs. We therefore inspect each candidate's Start-Of-Frame (SOF) marker and ONLY
 * accept 8-bit Baseline / Extended / Progressive DCT JPEGs (SOF0/SOF1/SOF2, 1 or 3 components).
 */
export function extractLargestJpeg(buffer: ArrayBuffer | Uint8Array): Uint8Array | null {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const len = bytes.length;
  let bestStart = -1;
  let bestEnd = -1;

  for (let i = 0; i < len - 4; i++) {
    if (bytes[i] !== 0xff || bytes[i + 1] !== 0xd8 || bytes[i + 2] !== 0xff) continue;
    const m = bytes[i + 3];
    // First marker after SOI: APPn (E0..EF), DQT (DB), DHT (C4), SOF0..2 (C0..C2), DRI (DD), COM (FE)
    if (
      !(
        (m >= 0xe0 && m <= 0xef) ||
        m === 0xdb ||
        m === 0xc4 ||
        m === 0xc0 ||
        m === 0xc1 ||
        m === 0xc2 ||
        m === 0xdd ||
        m === 0xfe
      )
    ) {
      continue;
    }

    const res = inspectJpeg(bytes, i);
    if (res.end > i + 16) {
      if (res.decodable && res.end - i > bestEnd - bestStart) {
        bestStart = i;
        bestEnd = res.end;
      }
      // Always advance past a parsed JPEG stream (including rejected SOF3 RAW sensor blocks!)
      // so we don't waste time scanning 30MB of sensor entropy data byte-by-byte.
      i = res.end - 1;
    }
  }

  return bestStart >= 0 ? bytes.subarray(bestStart, bestEnd) : null;
}

function inspectJpeg(bytes: Uint8Array, start: number): { end: number; decodable: boolean } {
  const len = bytes.length;
  let pos = start + 2; // right after FF D8
  let inEntropy = false;
  let hasValidSof = false;
  let hasRejectedSof = false;
  let hasSos = false;

  while (pos < len - 1) {
    if (!inEntropy) {
      if (bytes[pos] !== 0xff) return { end: -1, decodable: false };
      while (pos < len - 1 && bytes[pos + 1] === 0xff) pos++;
      if (pos >= len - 1) return { end: -1, decodable: false };
      const marker = bytes[pos + 1];
      pos += 2;

      if (marker === 0xd9) {
        return { end: pos, decodable: hasValidSof && !hasRejectedSof && hasSos };
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // standalone
      if (pos + 2 > len) return { end: -1, decodable: false };
      const segLen = (bytes[pos] << 8) | bytes[pos + 1];
      if (segLen < 2 || pos + segLen > len) return { end: -1, decodable: false };

      // Check Start Of Frame markers (0xC0..0xCF excluding DHT=0xC4, JPG=0xC8, DAC=0xCC)
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) {
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          // Baseline / Extended / Progressive DCT: verify 8-bit sample precision, sane dimensions, 1 or 3 components
          if (segLen >= 8) {
            const precision = bytes[pos + 2];
            const height = (bytes[pos + 3] << 8) | bytes[pos + 4];
            const width = (bytes[pos + 5] << 8) | bytes[pos + 6];
            const comps = bytes[pos + 7];
            if (precision === 8 && width >= 64 && height >= 64 && width <= 25000 && height <= 25000 && (comps === 1 || comps === 3)) {
              hasValidSof = true;
            } else {
              hasRejectedSof = true;
            }
          } else {
            hasRejectedSof = true;
          }
        } else {
          // SOF3 (0xC3 Lossless JPEG used by Canon CR2/DNG RAW data), arithmetic, differential, etc. -> NOT browser-decodable
          hasRejectedSof = true;
        }
      }

      pos += segLen;
      if (marker === 0xda) {
        hasSos = true;
        inEntropy = true;
      }
    } else {
      if (bytes[pos] === 0xff) {
        const next = bytes[pos + 1];
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
          pos += 2;
          continue;
        }
        if (next === 0xd9) {
          return { end: pos + 2, decodable: hasValidSof && !hasRejectedSof && hasSos };
        }
        if (next === 0xff) {
          pos++;
          continue;
        }
        // Another marker (e.g., progressive JPEG next scan or DHT)
        inEntropy = false;
        continue;
      }
      pos++;
    }
  }
  return { end: -1, decodable: false };
}

export function extractPreviewBlob(buffer: ArrayBuffer): Blob | null {
  const slice = extractLargestJpeg(buffer);
  if (!slice) return null;
  const copy = new Uint8Array(slice.byteLength);
  copy.set(slice);
  return new Blob([copy.buffer], { type: "image/jpeg" });
}
