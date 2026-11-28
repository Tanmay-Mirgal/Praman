import { createPrivateKey, createPublicKey, hkdfSync, sign, verify, type KeyObject } from "node:crypto";
import { config } from "../config";

/**
 * Ed25519 signing for public skill proofs. The key is derived from JWT_SECRET with HKDF,
 * so no extra secret is stored. Anyone holding the public key can verify a proof offline.
 */
const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

let cached: { priv: KeyObject; pub: KeyObject; secret: string } | null = null;
function keys() {
  if (!cached || cached.secret !== config.jwtSecret) {
    const seed = Buffer.from(hkdfSync("sha256", config.jwtSecret, "praman", "praman-credential-ed25519", 32));
    const priv = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519_PREFIX, seed]), format: "der", type: "pkcs8" });
    cached = { priv, pub: createPublicKey(priv), secret: config.jwtSecret };
  }
  return cached;
}

/** Stable JSON: keys sorted, so signing and verifying see identical bytes. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export const signPayload = (payload: unknown): string => sign(null, Buffer.from(canonical(payload)), keys().priv).toString("base64url");

export const verifyPayload = (payload: unknown, signature: string): boolean => {
  try {
    return verify(null, Buffer.from(canonical(payload)), keys().pub, Buffer.from(signature, "base64url"));
  } catch {
    return false;
  }
};

export const publicKeyPem = (): string => keys().pub.export({ type: "spki", format: "pem" }).toString();
