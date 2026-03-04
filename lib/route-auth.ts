import { NextRequest } from "next/server";
import { getPlayerIdFromRequest } from "@/lib/auth";

export async function requirePlayerId(req: NextRequest): Promise<string> {
  const playerId = await getPlayerIdFromRequest(req);
  if (!playerId) {
    throw new Error("UNAUTHORIZED");
  }
  return playerId;
}
