import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Per-tenant webhook secrets are stored encrypted (AES-256-GCM).
// TENANT_SECRET_KEY = base64 of 32 random bytes, kept only in Vercel.
// The tenant slug is bound to the ciphertext (AAD), so a secret copied from
// one tenant's row to another tenant's row will not decrypt.
// Stored format: v1.<iv>.<tag>.<ciphertext>  (all base64url)

function loadKey(rawKey: string | undefined): Buffer {
  if (!rawKey) throw new Error("TENANT_SECRET_KEY is not set");
  const key = Buffer.from(rawKey, "base64");
  if (key.length !== 32) throw new Error("TENANT_SECRET_KEY must be 32 bytes (base64)");
  return key;
}

export function encryptSecret(plain: string, tenantSlug: string, rawKey: string | undefined): string {
  const key = loadKey(rawKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(tenantSlug));
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptSecret(stored: string, tenantSlug: string, rawKey: string | undefined): string {
  const key = loadKey(rawKey);
  const parts = stored.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Unsupported secret format");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1], "base64url"));
  decipher.setAAD(Buffer.from(tenantSlug));
  decipher.setAuthTag(Buffer.from(parts[2], "base64url"));
  const plain = Buffer.concat([decipher.update(Buffer.from(parts[3], "base64url")), decipher.final()]);
  return plain.toString("utf8");
}
