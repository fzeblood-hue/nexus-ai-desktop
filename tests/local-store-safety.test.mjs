import test from "node:test";
import assert from "node:assert/strict";
import { normalizeLocalDb } from "../src/lib/local/store.ts";

test("normalizeLocalDb keeps existing chats, messages and unknown collections intact", () => {
  const legacy = {
    conversations: [{ id: "c1", title: "Existing chat", user_id: "u1" }],
    messages: [
      { id: "m1", conversation_id: "c1", role: "user", content: "hello" },
      { id: "m2", conversation_id: "c1", role: "assistant", content: "hi" }
    ],
    projects: [{ id: "p1", name: "Existing project" }],
    legacy_notes: [{ id: "n1", text: "do not drop me" }]
  };
  const db = normalizeLocalDb(legacy);
  assert.deepEqual(db.conversations, legacy.conversations);
  assert.deepEqual(db.messages, legacy.messages);
  assert.deepEqual(db.projects, legacy.projects);
  assert.deepEqual(db.legacy_notes, legacy.legacy_notes);
  // Missing known collections get fresh empty arrays, never undefined.
  assert.deepEqual(db.users, []);
  assert.deepEqual(db.activity_events, undefined);
  assert.deepEqual(db.model_capability_checks, []);
});

test("normalizeLocalDb never shares mutable default arrays between reads", () => {
  const a = normalizeLocalDb({ conversations: [] });
  const b = normalizeLocalDb({ conversations: [] });
  a.messages.push({ id: "mutated" });
  assert.deepEqual(b.messages, []);
  assert.deepEqual(normalizeLocalDb(null).messages, []);
});

test("normalizeLocalDb rejects non-array values for known collections without touching other data", () => {
  const db = normalizeLocalDb({
    conversations: [{ id: "c1" }],
    messages: "corrupted",
    profiles: null
  });
  assert.deepEqual(db.conversations, [{ id: "c1" }]);
  assert.deepEqual(db.messages, []);
  assert.deepEqual(db.profiles, []);
});

test("normalizeLocalDb tolerates empty/corrupt roots safely", () => {
  for (const value of [null, undefined, "", 42, [], "text"]) {
    const db = normalizeLocalDb(value);
    assert.deepEqual(db.conversations, []);
    assert.deepEqual(db.messages, []);
    assert.deepEqual(db.projects, []);
  }
});
