import { promises as fs } from "fs";
import path from "path";
import { SaveMeta, SaveState } from "@/lib/types";

const configuredRoot = process.env.SAVES_ROOT?.trim();
const SAVES_ROOT = configuredRoot && configuredRoot.length > 0
  ? configuredRoot
  : path.join(process.cwd(), "data", "saves");

function assertSafeId(value: string, label: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(value)) {
    throw new Error(`${label}_INVALID`);
  }
}

function playerDir(playerId: string) {
  assertSafeId(playerId, "PLAYER_ID");
  return path.join(SAVES_ROOT, playerId);
}

function saveDir(playerId: string, saveId: string) {
  assertSafeId(saveId, "SAVE_ID");
  return path.join(playerDir(playerId), saveId);
}

function metaPath(playerId: string, saveId: string) {
  return path.join(saveDir(playerId, saveId), "meta.json");
}

function statePath(playerId: string, saveId: string) {
  return path.join(saveDir(playerId, saveId), "state.json");
}

async function readJsonFile<T>(filepath: string): Promise<T> {
  const raw = await fs.readFile(filepath, "utf8");
  return JSON.parse(raw) as T;
}

async function writeJsonFile(filepath: string, data: unknown) {
  await fs.writeFile(filepath, JSON.stringify(data, null, 2), "utf8");
}

export async function ensureSaveRoot() {
  await fs.mkdir(SAVES_ROOT, { recursive: true });
}

export function buildSaveId() {
  const rand = Math.random().toString(36).slice(2, 8);
  return `save_${Date.now()}_${rand}`;
}

export async function listSaves(playerId: string): Promise<SaveMeta[]> {
  await ensureSaveRoot();
  const dir = playerDir(playerId);

  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const metas: SaveMeta[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const saveId = entry.name;
      try {
        const meta = await readJsonFile<SaveMeta>(metaPath(playerId, saveId));
        metas.push(meta);
      } catch {
        continue;
      }
    }

    return metas.sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
  } catch {
    return [];
  }
}

export async function createSave(playerId: string, saveName: string, state: SaveState): Promise<SaveMeta> {
  await ensureSaveRoot();

  const now = new Date().toISOString();
  const saveId = state.save_id;
  const dir = saveDir(playerId, saveId);

  await fs.mkdir(dir, { recursive: true });

  const meta: SaveMeta = {
    save_id: saveId,
    player_id: playerId,
    save_name: saveName,
    created_at: now,
    updated_at: now,
  };

  const nextState: SaveState = {
    ...state,
    updated_at: now,
  };

  await writeJsonFile(metaPath(playerId, saveId), meta);
  await writeJsonFile(statePath(playerId, saveId), nextState);

  return meta;
}

export async function deleteSave(playerId: string, saveId: string): Promise<void> {
  const dir = saveDir(playerId, saveId);
  await fs.rm(dir, { recursive: true, force: true });
}

export async function readSaveMeta(playerId: string, saveId: string): Promise<SaveMeta> {
  return readJsonFile<SaveMeta>(metaPath(playerId, saveId));
}

export async function readSaveState(playerId: string, saveId: string): Promise<SaveState> {
  return readJsonFile<SaveState>(statePath(playerId, saveId));
}

export async function writeSaveState(playerId: string, saveId: string, state: SaveState): Promise<SaveState> {
  const currentMeta = await readSaveMeta(playerId, saveId);
  const now = new Date().toISOString();

  const nextState: SaveState = {
    ...state,
    save_id: saveId,
    player_id: playerId,
    updated_at: now,
  };

  const nextMeta: SaveMeta = {
    ...currentMeta,
    updated_at: now,
  };

  await writeJsonFile(statePath(playerId, saveId), nextState);
  await writeJsonFile(metaPath(playerId, saveId), nextMeta);

  return nextState;
}
