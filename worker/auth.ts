import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";

let googleKeys: JWTVerifyGetKey | undefined;
/** Google's signing keys, fetched lazily and cached per isolate by jose. */
export function googleJwks(): JWTVerifyGetKey {
  googleKeys ??= createRemoteJWKSet(new URL(GOOGLE_JWKS_URL));
  return googleKeys;
}

export type GoogleProfile = {
  sub: string;
  email: string;
  name: string;
  picture: string;
};

/**
 * Verifies a Google Identity Services ID token: RS256 signature against
 * Google's keys, issuer, audience (our client ID), expiry, and a verified email.
 */
export async function verifyGoogleIdToken(
  token: string,
  clientId: string,
  keys: JWTVerifyGetKey = googleJwks(),
): Promise<GoogleProfile> {
  if (!clientId) throw new Error("GOOGLE_CLIENT_ID is not configured");
  const { payload } = await jwtVerify(token, keys, {
    issuer: GOOGLE_ISSUERS,
    audience: clientId,
    algorithms: ["RS256"],
    clockTolerance: 30,
  });
  if (typeof payload.sub !== "string" || !payload.sub) throw new Error("token has no subject");
  if (typeof payload.email !== "string" || payload.email_verified !== true) {
    throw new Error("email is not verified");
  }
  return {
    sub: payload.sub,
    email: payload.email,
    name: typeof payload.name === "string" ? payload.name : "",
    picture: typeof payload.picture === "string" ? payload.picture : "",
  };
}

export function randomToken(bytes = 32): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  let s = "";
  for (const b of buf) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
