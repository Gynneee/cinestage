import { describe, expect, it } from "vitest";
import { buildXmp, markToXmpFields, mergeXmp } from "./xmp";

describe("XMP sidecar generation & merge", () => {
  it("builds valid XMP with rating and label", () => {
    const xml = buildXmp({ rating: 4, label: "Green" });
    expect(xml).toContain('xmp:Rating="4"');
    expect(xml).toContain('xmp:Label="Green"');
    expect(xml).toContain("http://ns.adobe.com/xap/1.0/");
  });

  it("maps rejected marks to Rating -1", () => {
    expect(markToXmpFields({ rating: 3, flag: "reject" }).rating).toBe(-1);
    expect(markToXmpFields({ rating: 5, flag: "pick" }).rating).toBe(5);
  });

  it("merges attribute form without losing Lightroom crs tags", () => {
    const existing = `<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/" crs:Exposure2012="+0.50" xmp:Rating="1"/>
  </rdf:RDF>
</x:xmpmeta>`;
    const merged = mergeXmp(existing, { rating: 5, label: "Red" });
    expect(merged).toContain('crs:Exposure2012="+0.50"');
    expect(merged).toContain('xmp:Rating="5"');
    expect(merged).toContain('xmp:Label="Red"');
  });

  it("merges element form XMP tags", () => {
    const existing = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:Rating>2</xmp:Rating></rdf:Description></rdf:RDF></x:xmpmeta>`;
    const merged = mergeXmp(existing, { rating: -1 });
    expect(merged).toContain("<xmp:Rating>-1</xmp:Rating>");
  });
});
