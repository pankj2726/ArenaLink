import crypto from "node:crypto";

export const VERIFIER_PLAINTEXT = "arenalink-owner-v1";
export const DEFAULT_SCRYPT_N = 1 << 15; // 32768
export const FALLBACK_SCRYPT_N = 1 << 14; // 16384
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 32;

export function generateSalt(): Buffer {
  return crypto.randomBytes(16);
}

export function deriveKey(
  passphrase: string,
  salt: Buffer,
  scryptN: number = DEFAULT_SCRYPT_N
): Buffer {
  const maxmem = 128 * scryptN * SCRYPT_R * 2;
  return crypto.scryptSync(Buffer.from(passphrase, "utf8"), salt, KEY_LENGTH, {
    N: scryptN,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem,
  });
}

export function seal(
  key: Buffer,
  plaintext: Buffer | string,
  recordId: string
): { nonce: string; ciphertext: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(recordId, "utf8"));
  const data = Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(plaintext, "utf8");
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Store ciphertext + 16-byte GCM authTag together (same layout as Python cryptography AESGCM)
  const combined = Buffer.concat([encrypted, authTag]);
  return {
    nonce: iv.toString("base64"),
    ciphertext: combined.toString("base64"),
  };
}

export function openSealed(
  key: Buffer,
  nonceB64: string,
  ciphertextB64: string,
  recordId: string
): Buffer {
  const iv = Buffer.from(nonceB64, "base64");
  const combined = Buffer.from(ciphertextB64, "base64");
  if (combined.length < 16) {
    throw new Error("Invalid sealed payload");
  }
  const encrypted = combined.subarray(0, combined.length - 16);
  const authTag = combined.subarray(combined.length - 16);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(recordId, "utf8"));
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

export function generateClientToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}
