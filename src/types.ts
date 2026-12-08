export interface GeoPoint {
  lat: number;
  lng: number;
  label?: string;
}

export interface Project {
  id: string;
  name: string;
  date?: string; // YYYY-MM-DD shoot date
  location?: GeoPoint;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export type ShotSize = "ECU" | "CU" | "MCU" | "MS" | "MWS" | "WS" | "EWS" | "OTS" | "POV" | "Insert";
export type ShotStatus = "todo" | "shot" | "skipped";

export interface Shot {
  id: string;
  projectId: string;
  order: number;
  number: string;
  title: string;
  description: string;
  type: "photo" | "video";
  size?: ShotSize;
  angle?: string;
  movement?: string;
  lens?: string;
  aperture?: string;
  shutter?: string;
  iso?: string;
  fps?: string;
  talent?: string;
  props?: string;
  gear?: string;
  locationLabel?: string;
  location?: GeoPoint; // overrides project location for sun maths
  plannedTime?: string; // "HH:MM" on the project date (or plannedDate)
  plannedDate?: string; // YYYY-MM-DD override
  durationSec?: number;
  status: ShotStatus;
  lightingSetupId?: string;
  createdAt: number;
}

export interface LightingSetup {
  id: string;
  projectId: string;
  name: string;
  luxplotDoc: unknown;
  thumbnail?: Blob;
  createdAt: number;
}

export interface Stroke {
  points: [number, number, number][]; // x,y in 0..1 frame space, pressure
  color: string;
  size: number; // relative to frame width (0..1 * 1000)
  tool: "pen" | "marker" | "arrow";
}

export interface StoryFrame {
  id: string;
  projectId: string;
  shotId?: string;
  order: number;
  strokes: Stroke[];
  image?: Blob;
  caption: string;
  action: string;
  dialogue: string;
  durationSec?: number;
  createdAt: number;
}

export interface Board {
  projectId: string; // one whiteboard per project
  elements: unknown[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
  updatedAt: number;
}

export interface LutRecord {
  id: string;
  name: string;
  text: string; // raw .cube contents
  createdAt: number;
}

export type CullFlag = "pick" | "reject" | null;
export type ColorLabel = "Red" | "Yellow" | "Green" | "Blue" | "Purple";

export interface CullMark {
  rating: 0 | 1 | 2 | 3 | 4 | 5;
  flag: CullFlag;
  color?: ColorLabel;
}

export interface CullSession {
  id: string; // folder name + projectId
  projectId: string;
  folderName: string;
  folderPath?: string; // local filesystem path when opened via CineStage local bridge (works in Firefox/Chrome/Edge)
  dirHandle?: FileSystemDirectoryHandle;
  marks: Record<string, CullMark>; // keyed by group base name
  updatedAt: number;
}

export interface ClipLutMemory {
  clipKey: string; // file name + size
  lutIds: string[];
  builtin?: string;
  mix: number;
  updatedAt: number;
}
