import { useState } from "react";
import { Download, LocateFixed, Trash2 } from "lucide-react";
import { Modal } from "../components/Modal";
import { db, deleteProject } from "../store/db";
import { toast } from "../store/ui";
import { navigate } from "./router";
import { exportProject } from "../lib/projectIO";
import type { Project } from "../types";

export function ProjectSettings({ project, onClose }: { project: Project; onClose: () => void }) {
  const [name, setName] = useState(project.name);
  const [date, setDate] = useState(project.date ?? "");
  const [lat, setLat] = useState(project.location?.lat?.toString() ?? "");
  const [lng, setLng] = useState(project.location?.lng?.toString() ?? "");
  const [label, setLabel] = useState(project.location?.label ?? "");
  const [notes, setNotes] = useState(project.notes);

  const locate = () => {
    if (!navigator.geolocation) return toast("Geolocation not available", "bad");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLat(p.coords.latitude.toFixed(5));
        setLng(p.coords.longitude.toFixed(5));
        if (!label) setLabel("My location");
      },
      (e) => toast(`Location failed: ${e.message}`, "bad"),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const save = async () => {
    const la = parseFloat(lat),
      ln = parseFloat(lng);
    const location =
      Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180
        ? { lat: la, lng: ln, label: label || undefined }
        : undefined;
    await db.projects.update(project.id, {
      name: name.trim() || "Untitled shoot",
      date: date || undefined,
      location,
      notes,
      updatedAt: Date.now(),
    });
    toast("Project saved", "good");
    onClose();
  };

  const remove = async () => {
    if (!confirm(`Delete "${project.name}" and all its shots, boards and setups? This cannot be undone.`)) return;
    await deleteProject(project.id);
    navigate({});
  };

  return (
    <Modal
      title="Project settings"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost mr-auto text-bad" onClick={remove}>
            <Trash2 size={14} /> Delete
          </button>
          <button className="btn" onClick={() => exportProject(project.id)}>
            <Download size={14} /> Export
          </button>
          <button className="btn btn-primary" onClick={save}>
            Save
          </button>
        </>
      }
    >
      <div className="grid gap-3">
        <div>
          <label className="label">Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div>
          <label className="label">Shoot date</label>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label className="label">Location (used for sun planning)</label>
          <input
            className="input mb-2"
            placeholder="Label, e.g. Riverside park"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <div className="flex gap-2">
            <input className="input" placeholder="Latitude" value={lat} onChange={(e) => setLat(e.target.value)} />
            <input className="input" placeholder="Longitude" value={lng} onChange={(e) => setLng(e.target.value)} />
            <button className="btn btn-icon shrink-0" title="Use my location" onClick={locate}>
              <LocateFixed size={15} />
            </button>
          </div>
          <p className="mt-1 text-[11px] text-dim">Tip: you can also pick a spot on the map in Sun &amp; Light.</p>
        </div>
        <div>
          <label className="label">Notes</label>
          <textarea className="input" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}
