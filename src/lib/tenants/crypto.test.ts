import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { decryptSecret, encryptSecret } from "./crypto.ts";

const key = randomBytes(32).toString("base64");

test("encrypts and decrypts a secret", () => {
  const stored = encryptSecret("whsec_abc", "zeb-hazaragi", key);
  assert.ok(stored.startsWith("v1."));
  assert.ok(!stored.includes("whsec_abc"));
  assert.equal(decryptSecret(stored, "zeb-hazaragi", key), "whsec_abc");
});

test("same secret encrypts differently each time", () => {
  assert.notEqual(encryptSecret("x", "a-b", key), encryptSecret("x", "a-b", key));
});

test("a secret copied to another tenant does not decrypt", () => {
  const stored = encryptSecret("whsec_abc", "zeb-hazaragi", key);
  assert.throws(() => decryptSecret(stored, "sample-cafe", key));
});

test("wrong key or tampered data fails", () => {
  const stored = encryptSecret("whsec_abc", "zeb-hazaragi", key);
  assert.throws(() => decryptSecret(stored, "zeb-hazaragi", randomBytes(32).toString("base64")));
  const parts = stored.split(".");
  parts[3] = Buffer.from("tampered").toString("base64url");
  assert.throws(() => decryptSecret(parts.join("."), "zeb-hazaragi", key));
});

test("missing or short key is refused", () => {
  assert.throws(() => encryptSecret("x", "a-b", undefined), /not set/);
  assert.throws(() => encryptSecret("x", "a-b", Buffer.from("short").toString("base64")), /32 bytes/);
});
