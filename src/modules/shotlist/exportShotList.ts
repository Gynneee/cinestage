import { downloadBlob, safeName } from "../../lib/projectIO";
import { atLocal, phaseLabel, sunSummary } from "../sun/sun";
import type { LightingSetup, Project, Shot } from "../../types";

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportShotsCsv(project: Project, shots: Shot[], setups: LightingSetup[]) {
  const setupMap = new Map(setups.map((s) => [s.id, s.name]));
  const headers = [
    "#",
    "Title",
    "Type",
    "Size",
    "Angle",
    "Movement",
    "Lens",
    "Aperture",
    "Shutter",
    "ISO",
    "FPS",
    "Time",
    "Location",
    "Lighting Setup",
    "Duration (s)",
    "Status",
    "Talent",
    "Props",
    "Gear",
    "Description",
  ];
  const rows = shots.map((s) => [
    s.number,
    s.title,
    s.type,
    s.size ?? "",
    s.angle ?? "",
    s.movement ?? "",
    s.lens ?? "",
    s.aperture ?? "",
    s.shutter ?? "",
    s.iso ?? "",
    s.fps ?? "",
    s.plannedTime ?? "",
    s.locationLabel ?? "",
    s.lightingSetupId ? setupMap.get(s.lightingSetupId) ?? "" : "",
    s.durationSec ?? "",
    s.status,
    s.talent ?? "",
    s.props ?? "",
    s.gear ?? "",
    s.description,
  ]);
  const csv = [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
  downloadBlob(`${safeName(project.name)}-shotlist.csv`, new Blob([csv], { type: "text/csv;charset=utf-8" }));
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function printCallSheet(project: Project, shots: Shot[], setups: LightingSetup[]) {
  const setupMap = new Map(setups.map((s) => [s.id, s.name]));
  const w = window.open("", "_blank", "width=1024,height=768");
  if (!w) return;
  const rowsHtml = shots
    .map((s) => {
      const loc = s.location ?? project.location;
      const dt = s.plannedTime ? atLocal(s.plannedDate ?? project.date, s.plannedTime) : undefined;
      const sun = dt && loc ? sunSummary(dt, loc.lat, loc.lng) : undefined;
      const setupName = s.lightingSetupId ? setupMap.get(s.lightingSetupId) : undefined;
      const cam = [s.size, s.lens, s.aperture, s.shutter, s.iso ? `ISO ${s.iso}` : "", s.fps ? `${s.fps}fps` : ""]
        .filter(Boolean)
        .join(" · ");
      return `<tr>
        <td style="text-align:center">${s.status === "shot" ? "☑" : "☐"}</td>
        <td><strong>${esc(s.number)}</strong></td>
        <td><strong>${esc(s.title || "Untitled")}</strong>${s.description ? `<div class="sub">${esc(s.description)}</div>` : ""}</td>
        <td>${esc(s.type)}</td>
        <td>${esc(cam || "—")}${s.movement ? `<div class="sub">${esc(s.movement)}</div>` : ""}</td>
        <td>${esc(s.plannedTime || "—")}${sun ? `<div class="sub">${esc(phaseLabel[sun.phase])} (${esc(sun.text)})</div>` : ""}</td>
        <td>${esc(setupName || "—")}</td>
        <td>${esc([s.locationLabel, s.talent, s.gear].filter(Boolean).join(" · ") || "—")}</td>
      </tr>`;
    })
    .join("");

  w.document.write(`<!doctype html>
<html><head><meta charset="utf-8"><title>${esc(project.name)} — Shot List</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #111; margin: 24px; font-size: 12px; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  .meta { color: #555; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
  .sub { color: #555; font-size: 11px; margin-top: 2px; }
  @media print { body { margin: 10mm; } }
</style></head>
<body>
  <h1>${esc(project.name)} — Shot List</h1>
  <div class="meta">${esc([project.date, project.location?.label, `${shots.length} shots`].filter(Boolean).join(" · "))}</div>
  <table>
    <thead><tr><th style="width:28px">✓</th><th style="width:42px">#</th><th>Shot</th><th style="width:52px">Type</th><th>Camera / Move</th><th style="width:120px">Time / Sun</th><th style="width:110px">Lighting</th><th>Location / Notes</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <script>window.onload = () => window.print();</script>
</body></html>`);
  w.document.close();
}
