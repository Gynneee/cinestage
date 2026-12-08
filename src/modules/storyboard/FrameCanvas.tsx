import { useEffect, useRef, useState } from "react";
import { normalizePoint, strokeHitTest, strokeToSvgPath } from "./sbUtils";
import type { Stroke } from "../../types";

export type DrawTool = "pen" | "marker" | "arrow" | "eraser";

export function FramePreview({
  strokes,
  image,
  aspectRatio,
  onionStrokes,
  guides,
  className = "",
}: {
  strokes: Stroke[];
  image?: Blob;
  aspectRatio: number;
  onionStrokes?: Stroke[];
  guides?: { thirds?: boolean; cross?: boolean; safe?: boolean };
  className?: string;
}) {
  const [imgUrl, setImgUrl] = useState<string>();
  useEffect(() => {
    if (!image) return setImgUrl(undefined);
    const u = URL.createObjectURL(image);
    setImgUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [image]);

  const W = 800;
  const H = Math.round(W / aspectRatio);

  const renderStroke = (s: Stroke, idx: number, opacityMult = 1) => {
    if (s.tool === "arrow" && s.points.length >= 2) {
      const a = s.points[0];
      const b = s.points[s.points.length - 1];
      const x1 = a[0] * W,
        y1 = a[1] * H,
        x2 = b[0] * W,
        y2 = b[1] * H;
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const head = Math.max(10, (s.size / 1000) * W * 2.4);
      const p1x = x2 - head * Math.cos(angle - Math.PI / 6);
      const p1y = y2 - head * Math.sin(angle - Math.PI / 6);
      const p2x = x2 - head * Math.cos(angle + Math.PI / 6);
      const p2y = y2 - head * Math.sin(angle + Math.PI / 6);
      return (
        <g key={idx} opacity={opacityMult}>
          <line
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={s.color}
            strokeWidth={Math.max(2, (s.size / 1000) * W)}
            strokeLinecap="round"
          />
          <polygon points={`${x2},${y2} ${p1x},${p1y} ${p2x},${p2y}`} fill={s.color} />
        </g>
      );
    }
    const d = strokeToSvgPath(s, W, H);
    if (!d) return null;
    return <path key={idx} d={d} fill={s.color} opacity={(s.tool === "marker" ? 0.42 : 0.96) * opacityMult} />;
  };

  return (
    <div
      className={`relative overflow-hidden bg-[#111217] select-none ${className}`}
      style={{ aspectRatio: String(aspectRatio) }}
    >
      {imgUrl && <img src={imgUrl} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover" />}
      <svg viewBox={`0 0 ${W} ${H}`} className="pointer-events-none absolute inset-0 h-full w-full">
        {guides?.thirds && (
          <g stroke="rgba(255,255,255,0.22)" strokeWidth={1}>
            <line x1={W / 3} y1={0} x2={W / 3} y2={H} />
            <line x1={(W * 2) / 3} y1={0} x2={(W * 2) / 3} y2={H} />
            <line x1={0} y1={H / 3} x2={W} y2={H / 3} />
            <line x1={0} y1={(H * 2) / 3} x2={W} y2={(H * 2) / 3} />
          </g>
        )}
        {guides?.cross && (
          <g stroke="rgba(242,171,132,0.45)" strokeWidth={1.2}>
            <line x1={W / 2 - 14} y1={H / 2} x2={W / 2 + 14} y2={H / 2} />
            <line x1={W / 2} y1={H / 2 - 14} x2={W / 2} y2={H / 2 + 14} />
          </g>
        )}
        {guides?.safe && (
          <g fill="none" stroke="rgba(255,255,255,0.22)" strokeDasharray="5 4" strokeWidth={1}>
            <rect x={W * 0.05} y={H * 0.05} width={W * 0.9} height={H * 0.9} />
            <rect x={W * 0.1} y={H * 0.1} width={W * 0.8} height={H * 0.8} />
          </g>
        )}
        {onionStrokes?.map((s, i) => renderStroke(s, i, 0.22))}
        {strokes.map((s, i) => renderStroke(s, i, 1))}
      </svg>
    </div>
  );
}

export function FrameCanvas({
  strokes,
  onChange,
  image,
  aspectRatio,
  tool,
  color,
  size,
  onionStrokes,
  guides,
}: {
  strokes: Stroke[];
  onChange: (next: Stroke[]) => void;
  image?: Blob;
  aspectRatio: number;
  tool: DrawTool;
  color: string;
  size: number;
  onionStrokes?: Stroke[];
  guides: { thirds: boolean; cross: boolean; safe: boolean };
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Stroke | null>(null);
  const erasingRef = useRef(false);

  const getNorm = (e: React.PointerEvent) => {
    const rect = boxRef.current!.getBoundingClientRect();
    return normalizePoint(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, e.pressure);
  };

  const eraseAt = (pt: [number, number, number]) => {
    const next = strokes.filter((s) => !strokeHitTest(s, pt[0], pt[1], 0.028));
    if (next.length !== strokes.length) onChange(next);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNorm(e);
    if (tool === "eraser") {
      erasingRef.current = true;
      eraseAt(pt);
      return;
    }
    setDraft({ tool, color, size, points: [pt] });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (tool === "eraser") {
      if (erasingRef.current) eraseAt(getNorm(e));
      return;
    }
    if (!draft) return;
    const pt = getNorm(e);
    if (draft.tool === "arrow") {
      setDraft({ ...draft, points: [draft.points[0], pt] });
    } else {
      setDraft({ ...draft, points: [...draft.points, pt] });
    }
  };

  const onPointerUp = () => {
    if (erasingRef.current) {
      erasingRef.current = false;
      return;
    }
    if (draft) {
      onChange([...strokes, draft]);
      setDraft(null);
    }
  };

  const displayStrokes = draft ? [...strokes, draft] : strokes;

  return (
    <div
      ref={boxRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className="relative w-full touch-none overflow-hidden rounded-lg border border-line cursor-crosshair"
    >
      <FramePreview
        strokes={displayStrokes}
        image={image}
        aspectRatio={aspectRatio}
        onionStrokes={onionStrokes}
        guides={guides}
      />
    </div>
  );
}
