import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { describe, expect, it } from "vitest";
import { cleanItems, extractList, generateTasks, mockTasks } from "../../worker/ai";
import { verifyGoogleIdToken } from "../../worker/auth";
import { parseSyncRequest } from "../../worker/validate";

const CLIENT = "client-123.apps.googleusercontent.com";

async function keys() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  return { privateKey, jwks: createLocalJWKSet({ keys: [jwk] }) };
}

function token(privateKey: CryptoKey, claims: Record<string, unknown> = {}, opts: { iss?: string; aud?: string; exp?: string } = {}) {
  return new SignJWT({ email: "u@example.com", email_verified: true, name: "U", picture: "https://x/p.png", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setSubject("google-sub-1")
    .setIssuer(opts.iss ?? "https://accounts.google.com")
    .setAudience(opts.aud ?? CLIENT)
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? "1h")
    .sign(privateKey);
}

describe("verifyGoogleIdToken", () => {
  it("accepts a valid token from either Google issuer", async () => {
    const { privateKey, jwks } = await keys();
    const profile = await verifyGoogleIdToken(await token(privateKey), CLIENT, jwks);
    expect(profile).toEqual({ sub: "google-sub-1", email: "u@example.com", name: "U", picture: "https://x/p.png" });
    await expect(verifyGoogleIdToken(await token(privateKey, {}, { iss: "accounts.google.com" }), CLIENT, jwks)).resolves.toBeTruthy();
  });

  it("rejects wrong audience, issuer, expiry, unverified email and foreign keys", async () => {
    const { privateKey, jwks } = await keys();
    await expect(verifyGoogleIdToken(await token(privateKey, {}, { aud: "other" }), CLIENT, jwks)).rejects.toThrow();
    await expect(verifyGoogleIdToken(await token(privateKey, {}, { iss: "https://evil.example" }), CLIENT, jwks)).rejects.toThrow();
    await expect(verifyGoogleIdToken(await token(privateKey, {}, { exp: "-10m" }), CLIENT, jwks)).rejects.toThrow();
    await expect(verifyGoogleIdToken(await token(privateKey, { email_verified: false }), CLIENT, jwks)).rejects.toThrow();
    const other = await keys();
    await expect(verifyGoogleIdToken(await token(other.privateKey), CLIENT, jwks)).rejects.toThrow();
    await expect(verifyGoogleIdToken(await token(privateKey), "", jwks)).rejects.toThrow();
  });
});

describe("ai helpers", () => {
  it("reads every answer shape the models produce", () => {
    expect(extractList({ response: { tasks: ["a", "b"] } })).toEqual(["a", "b"]);
    expect(extractList({ response: '{"tasks":["a","b"]}' })).toEqual(["a", "b"]);
    expect(extractList({ response: 'Sure! ```json\n{"tasks":["a"]}\n```' })).toEqual(["a"]);
    expect(extractList({ response: "- a\n- b" })).toEqual(["- a", "- b"]);
    expect(extractList({ choices: [{ message: { content: '{"tasks":["c"]}' } }] })).toEqual(["c"]);
    // Shape returned by @cf/google/gemma-4-26b-a4b-it (OpenAI-style, pretty JSON).
    expect(extractList({ choices: [{ message: { content: '{\n  "tasks": [\n    "新幹線を取る",\n    "ホテルを取る"\n  ]\n}' } }], response: undefined })).toEqual(["新幹線を取る", "ホテルを取る"]);
    expect(extractList({ response: { tasks: [{ title: "t" }] } })).toEqual(["t"]);
    expect(extractList(["x"])).toEqual(["x"]);
    expect(extractList(null)).toEqual([]);
  });

  it("cleans bullets, numbering, blanks and duplicates", () => {
    expect(cleanItems(["- a", "1. b", "（2）c", "・d", "  ", "a", "e  f"])).toEqual(["a", "b", "c", "d", "e f"]);
    expect(cleanItems(Array.from({ length: 30 }, (_, i) => `t${i}`))).toHaveLength(12);
  });

  it("calls the model with JSON mode and returns clean items", async () => {
    let seen: Record<string, unknown> = {};
    const fake = {
      run: async (model: string, input: Record<string, unknown>) => {
        seen = { model, ...input };
        return { response: { tasks: ["1. 牛乳を買う", "銀行に行く"] } };
      },
    };
    const items = await generateTasks(fake, "@cf/test/model", "牛乳と銀行", "split");
    expect(items).toEqual(["牛乳を買う", "銀行に行く"]);
    expect(seen.model).toBe("@cf/test/model");
    expect((seen.response_format as { type: string }).type).toBe("json_schema");
    expect(seen.chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it("mock answers are deterministic", () => {
    expect(mockTasks("a、b。c", "split")).toEqual(["a", "b", "c"]);
    expect(mockTasks("引っ越し", "breakdown")).toEqual(["引っ越しの準備", "引っ越しを進める", "引っ越しを確認"]);
  });
});

describe("parseSyncRequest", () => {
  it("keeps the newest copy when an id repeats", () => {
    const id = crypto.randomUUID();
    const base = { id, text: "a", status: "todo", deleted: false, createdAt: 1, updatedAt: 1 };
    const res = parseSyncRequest({ since: 0, changes: [base, { ...base, text: "b", updatedAt: 2 }, { ...base, text: "c", updatedAt: 1 }] }, Date.now());
    expect(res.ok && res.value.changes).toEqual([{ ...base, text: "b", updatedAt: 2 }]);
  });
});
