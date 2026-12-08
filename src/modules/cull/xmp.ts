import type { ColorLabel, CullMark } from "../../types";

export interface XmpFields {
  rating?: number; // -1 (reject), 0..5
  label?: ColorLabel;
}

export function markToXmpFields(mark: CullMark): XmpFields {
  const rating = mark.flag === "reject" ? -1 : mark.rating;
  return { rating, label: mark.color };
}

export function buildXmp(fields: XmpFields): string {
  const attrs: string[] = ['xmlns:xmp="http://ns.adobe.com/xap/1.0/"'];
  if (fields.rating !== undefined) attrs.push(`xmp:Rating="${fields.rating}"`);
  if (fields.label) attrs.push(`xmp:Label="${fields.label}"`);
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="CineStage">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about="" ${attrs.join(" ")}/>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

/**
 * Update xmp:Rating and xmp:Label in an existing XMP sidecar while preserving
 * all other metadata (such as Lightroom crs: develop settings).
 */
export function mergeXmp(existing: string, fields: XmpFields): string {
  if (!existing || !/<rdf:Description\b/i.test(existing)) {
    return buildXmp(fields);
  }
  let out = existing;

  const updateTag = (name: "Rating" | "Label", value?: string | number) => {
    const attrRe = new RegExp(`(\\bxmp:${name}=)"[^"]*"`, "i");
    const elemRe = new RegExp(`(<xmp:${name}\\b[^>]*>)[^<]*(</xmp:${name}>)`, "i");

    if (value === undefined) return;
    const strVal = String(value);

    if (attrRe.test(out)) {
      out = out.replace(attrRe, `$1"${strVal}"`);
    } else if (elemRe.test(out)) {
      out = out.replace(elemRe, `$1${strVal}$2`);
    } else {
      // Ensure xmlns:xmp is declared on rdf:Description or rdf:RDF
      const hasNs = /xmlns:xmp\s*=/i.test(out);
      out = out.replace(/<rdf:Description\b([^>]*?)(\/?>)/i, (_m, attrs, close) => {
        const ns = hasNs ? "" : ' xmlns:xmp="http://ns.adobe.com/xap/1.0/"';
        return `<rdf:Description${attrs}${ns} xmp:${name}="${strVal}"${close}`;
      });
    }
  };

  if (fields.rating !== undefined) updateTag("Rating", fields.rating);
  if (fields.label) updateTag("Label", fields.label);
  return out;
}
