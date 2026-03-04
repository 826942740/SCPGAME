import { promises as fs } from "fs";
import path from "path";

type UserRecord = {
  player_id: string;
  username: string;
  password: string;
  display_name: string;
};

const USERS_FILE = path.join(process.cwd(), "data", "users", "users.json");

export async function getUserByCredentials(username: string, password: string): Promise<UserRecord | null> {
  const raw = await fs.readFile(USERS_FILE, "utf8");
  const users = JSON.parse(raw) as UserRecord[];
  return users.find((u) => u.username === username && u.password === password) ?? null;
}

export async function getUserByPlayerId(playerId: string): Promise<UserRecord | null> {
  const raw = await fs.readFile(USERS_FILE, "utf8");
  const users = JSON.parse(raw) as UserRecord[];
  return users.find((u) => u.player_id === playerId) ?? null;
}
