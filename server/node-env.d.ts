declare const process: { platform: string };

declare class Buffer extends Uint8Array {
  static from(input: string, encoding?: string): Buffer;
  static from(input: ArrayBuffer | Uint8Array, byteOffset?: number, length?: number): Buffer;
  static isBuffer(obj: unknown): obj is Buffer;
  static concat(list: Uint8Array[]): Buffer;
  toString(encoding?: string): string;
}

declare module "node:fs/promises" {
  export interface Dirent {
    name: string;
    isFile(): boolean;
    isDirectory(): boolean;
  }
  export interface Stats {
    isFile(): boolean;
    isDirectory(): boolean;
    size: number;
  }
  export interface FileHandle {
    read(buffer: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesRead: number }>;
    close(): Promise<void>;
  }
  export function open(p: string, flags?: string): Promise<FileHandle>;
  export function stat(p: string): Promise<Stats>;
  export function mkdir(p: string, opts?: { recursive?: boolean }): Promise<string | undefined>;
  export function readdir(p: string, opts: { withFileTypes: true }): Promise<Dirent[]>;
  export function readdir(p: string): Promise<string[]>;
  export function readFile(p: string): Promise<Buffer>;
  export function readFile(p: string, encoding: "utf8"): Promise<string>;
  export function writeFile(p: string, data: Uint8Array | string): Promise<void>;
  export function rename(oldPath: string, newPath: string): Promise<void>;
  export function unlink(p: string): Promise<void>;
  export function mkdtemp(prefix: string): Promise<string>;
  export function rm(p: string, opts?: { recursive?: boolean; force?: boolean }): Promise<void>;
}

declare module "node:path" {
  export function resolve(...paths: string[]): string;
  export function join(...paths: string[]): string;
  export function basename(p: string): string;
  export function extname(p: string): string;
  const _default: {
    resolve: typeof resolve;
    join: typeof join;
    basename: typeof basename;
    extname: typeof extname;
  };
  export default _default;
}

declare module "node:os" {
  export function tmpdir(): string;
  const _default: { tmpdir: typeof tmpdir };
  export default _default;
}

declare module "node:child_process" {
  export function execFile(
    file: string,
    args: string[],
    opts: { timeout?: number },
    cb: (err: Error | null, stdout: string, stderr: string) => void,
  ): void;
}

declare module "http" {
  export interface IncomingMessage extends AsyncIterable<Buffer | Uint8Array | string> {
    url?: string;
    method?: string;
  }
  export interface ServerResponse {
    statusCode: number;
    setHeader(name: string, value: string): void;
    end(chunk?: string | Uint8Array): void;
  }
}

declare module "node:http" {
  export * from "http";
}
