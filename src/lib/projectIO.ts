import { db, uid } from "../store/db";
import { toast } from "../store/ui";
import type { Board, LightingSetup, Project, Shot, StoryFrame } from "../types";

const blobToDataURL = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = rej;
    r.readAsDataURL(b);
  });

const dataURLToBlob = async (u: string) => (await fetch(u)).blob();

export function downloadBlob(name: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export const safeName = (s: string) => s.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "project";

export async function exportProject(projectId: string) {
  const project = await db.projects.get(projectId);
  if (!project) return;
  const shots = await db.shots.where("projectId").equals(projectId).toArray();
  const lighting = await Promise.all(
    (await db.lighting.where("projectId").equals(projectId).toArray()).map(async (l) => ({
      ...l,
      thumbnail: l.thumbnail ? await blobToDataURL(l.thumbnail) : undefined,
    })),
  );
  const frames = await Promise.all(
    (await db.frames.where("projectId").equals(projectId).toArray()).map(async (f) => ({
      ...f,
      image: f.image ? await blobToDataURL(f.image) : undefined,
    })),
  );
  const board = await db.boards.get(projectId);
  const payload = { app: "cinestage", version: 1, project, shots, lighting, frames, board };
  downloadBlob(
    `${safeName(project.name)}.cinestage.json`,
    new Blob([JSON.stringify(payload)], { type: "application/json" }),
  );
  toast("Project exported", "good");
}

/** Imports as a NEW project (fresh ids) so it never overwrites existing work. */
export async function importProject(file: File): Promise<string | undefined> {
  try {
    const data = JSON.parse(await file.text());
    if (data?.app !== "cinestage" || !data.project) throw new Error("Not a CineStage project file.");
    const pid = uid();
    const now = Date.now();
    const project: Project = { ...data.project, id: pid, name: data.project.name, createdAt: now, updatedAt: now };
    const lightMap = new Map<string, string>();
    const shotMap = new Map<string, string>();
    const lighting: LightingSetup[] = await Promise.all(
      (data.lighting ?? []).map(async (l: any) => {
        const id = uid();
        lightMap.set(l.id, id);
        return { ...l, id, projectId: pid, thumbnail: l.thumbnail ? await dataURLToBlob(l.thumbnail) : undefined };
      }),
    );
    const shots: Shot[] = (data.shots ?? []).map((s: Shot) => {
      const id = uid();
      shotMap.set(s.id, id);
      return { ...s, id, projectId: pid, lightingSetupId: s.lightingSetupId ? lightMap.get(s.lightingSetupId) : undefined };
    });
    const frames: StoryFrame[] = await Promise.all(
      (data.frames ?? []).map(async (f: any) => ({
        ...f,
        id: uid(),
        projectId: pid,
        shotId: f.shotId ? shotMap.get(f.shotId) : undefined,
        image: f.image ? await dataURLToBlob(f.image) : undefined,
      })),
    );
    await db.transaction("rw", [db.projects, db.shots, db.lighting, db.frames, db.boards], async () => {
      await db.projects.add(project);
      await db.lighting.bulkAdd(lighting);
      await db.shots.bulkAdd(shots);
      await db.frames.bulkAdd(frames);
      if (data.board) await db.boards.put({ ...(data.board as Board), projectId: pid });
    });
    toast(`Imported "${project.name}"`, "good");
    return pid;
  } catch (e: any) {
    toast(`Import failed: ${e.message ?? e}`, "bad");
  }
}
