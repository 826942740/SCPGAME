import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextRequest } from "next/server";

const COOKIE_NAME = "scp_token";
const ISSUER = "scpgame";
const AUDIENCE = "scp-client";

function getSecret() {
  const raw = process.env.AUTH_SECRET || "dev-auth-secret-change-me";
  return new TextEncoder().encode(raw);
}

export async function issueAuthToken(playerId: string) {
  return new SignJWT({ player_id: playerId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getSecret());
}

export async function setAuthCookie(playerId: string) {
  const token = await issueAuthToken(playerId);
  cookies().set({
    name: COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export function clearAuthCookie() {
  cookies().delete(COOKIE_NAME);
}

export async function getPlayerIdFromRequest(req: NextRequest): Promise<string | null> {
  const token = req.cookies.get(COOKIE_NAME)?.value;
  if (!token) return null;

  try {
    const verified = await jwtVerify(token, getSecret(), {
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    const playerId = verified.payload.player_id;
    if (typeof playerId !== "string" || playerId.length === 0) return null;
    return playerId;
  } catch {
    return null;
  }
}
