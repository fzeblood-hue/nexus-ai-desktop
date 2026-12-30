import test from "node:test";
import assert from "node:assert/strict";
import {
  HANDOFF_TTL_MS,
  decodeHandoffCode,
  encodeHandoffCode,
  safeHandoffNext
} from "../src/lib/local/handoff-code.ts";

const SECRET = "test-handoff-secret";

test("handoff code round-trips token and next path", () => {
  const now = 1_800_000_000_000;
  const code = encodeHandoffCode(SECRET, "v2.session-token", "/dashboard", now);
  const decoded = decodeHandoffCode(SECRET, code, now + 1000);
  assert.ok(decoded);
  assert.equal(decoded.token, "v2.session-token");
  assert.equal(decoded.next, "/dashboard");
  assert.equal(decoded.exp, now + HANDOFF_TTL_MS);
});

test("each handoff code is unique even for identical inputs", () => {
  const now = 1_800_000_000_000;
  const a = encodeHandoffCode(SECRET, "tok", "/chat", now);
  const b = encodeHandoffCode(SECRET, "tok", "/chat", now);
  assert.notEqual(a, b);
  assert.notEqual(decodeHandoffCode(SECRET, a, now).jti, decodeHandoffCode(SECRET, b, now).jti);
});

test("unsafe next targets fall back to /dashboard", () => {
  assert.equal(safeHandoffNext("//evil.example"), "/dashboard");
  assert.equal(safeHandoffNext("https://evil.example"), "/dashboard");
  assert.equal(safeHandoffNext(""), "/dashboard");
  assert.equal(safeHandoffNext("/settings/free"), "/settings/free");
  const code = encodeHandoffCode(SECRET, "tok", "//evil.example");
  assert.equal(decodeHandoffCode(SECRET, code).next, "/dashboard");
});

test("handoff code rejects tampering, wrong secrets and expiry", () => {
  const now = 1_800_000_000_000;
  const code = encodeHandoffCode(SECRET, "tok", "/dashboard", now);
  const [version, body, sig] = code.split(".");

  assert.equal(decodeHandoffCode("other-secret", code, now), null);
  assert.equal(decodeHandoffCode(SECRET, `${version}.${body}.${sig.slice(0, -2)}AA`, now), null);

  const forged = Buffer.from(JSON.stringify({ token: "stolen", next: "/", exp: now + 999999, jti: "x" }), "utf-8").toString("base64url");
  assert.equal(decodeHandoffCode(SECRET, `${version}.${forged}.${sig}`, now), null);

  assert.ok(decodeHandoffCode(SECRET, code, now + HANDOFF_TTL_MS - 1));
  assert.equal(decodeHandoffCode(SECRET, code, now + HANDOFF_TTL_MS), null);
});

test("legacy random codes and garbage are rejected", () => {
  assert.equal(decodeHandoffCode(SECRET, "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6", Date.now()), null);
  assert.equal(decodeHandoffCode(SECRET, "v1..", Date.now()), null);
  assert.equal(decodeHandoffCode(SECRET, "", Date.now()), null);
});
