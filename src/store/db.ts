import Dexie, { type Table } from "dexie";
import type {
  Board,
  ClipLutMemory,
  CullSession,
  LightingSetup,
  LutRecord,
  Project,
  Shot,
  StoryFrame,
} from "../types";

export class CineDB extends Dexie {
  projects!: Table<Project, string>;
  shots!: Table<Shot, string>;
  lighting!: Table<LightingSetup, string>;
  frames!: Table<StoryFrame, string>;
  boards!: Table<Board, string>;
  luts!: Table<LutRecord, string>;
  cull!: Table<CullSession, string>;
  clipLuts!: Table<ClipLutMemory, string>;
  kv!: Table<{ key: string; value: unknown }, string>;

  constructor() {
    super("cinestage");
    this.version(1).stores({
      projects: "id, updatedAt",
      shots: "id, projectId, order",
      lighting: "id, projectId",
      frames: "id, projectId, shotId, order",
      boards: "projectId",
      luts: "id, name",
      cull: "id, projectId",
      clipLuts: "clipKey",
      kv: "key",
    });
  }
}

export const db = new CineDB();

export const uid = () =>
  (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 18);

export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key);
  return (row?.value as T) ?? fallback;
}
export async function kvSet(key: string, value: unknown) {
  await db.kv.put({ key, value });
}

export async function touchProject(projectId: string) {
  await db.projects.update(projectId, { updatedAt: Date.now() });
}

export async function deleteProject(projectId: string) {
  await db.transaction("rw", [db.projects, db.shots, db.lighting, db.frames, db.boards, db.cull], async () => {
    await db.shots.where("projectId").equals(projectId).delete();
    await db.lighting.where("projectId").equals(projectId).delete();
    await db.frames.where("projectId").equals(projectId).delete();
    await db.cull.where("projectId").equals(projectId).delete();
    await db.boards.delete(projectId);
    await db.projects.delete(projectId);
  });
}
