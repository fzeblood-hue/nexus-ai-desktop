import test from "node:test";
import assert from "node:assert/strict";
import {
  detectConversationIntent,
  isSubstantiallySimilar,
  normalizeForCompare,
  textSimilarity
} from "../src/lib/repetition.ts";
import {
  createTaskRecord,
  isActionableRequest,
  isConversationalQuestion,
  latestActiveTask,
  latestTask,
  saveTask
} from "../src/lib/task-memory.ts";

// Minimal browser shims so task-memory can use its localStorage fallback.
const store = new Map();
globalThis.window = globalThis;
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
};

test("intent detection: greetings, verify, continue, cancel, other", () => {
  assert.equal(detectConversationIntent("yo"), "greeting");
  assert.equal(detectConversationIntent("wsp"), "greeting");
  assert.equal(detectConversationIntent("Hey!"), "greeting");
  assert.equal(detectConversationIntent("verify it"), "verify");
  assert.equal(detectConversationIntent("check it"), "verify");
  assert.equal(detectConversationIntent("did it work?"), "verify");
  assert.equal(detectConversationIntent("continue"), "continue");
  assert.equal(detectConversationIntent("resume"), "continue");
  assert.equal(detectConversationIntent("cancel"), "cancel");
  assert.equal(detectConversationIntent("open discord"), "other");
  assert.equal(detectConversationIntent("build me a landing page"), "other");
});

test("greetings are chat, not actionable tasks", () => {
  assert.equal(isActionableRequest("yo"), false);
  assert.equal(isActionableRequest("wsp"), false);
  assert.equal(isActionableRequest("verify it"), false);
  assert.equal(isActionableRequest("continue"), false);
  assert.equal(isActionableRequest("can you fix yourself?"), false);
  assert.equal(isConversationalQuestion("can you fix yourself?"), true);
  assert.equal(isActionableRequest("open discord"), true);
});

test("repetition detection catches near-identical replies", () => {
  const prev =
    "Sure! Here is how you can open Discord on your Windows computer: press the Windows key, type Discord, and click the app.";
  const same = "Sure! Here is how you can open Discord on your Windows computer: press the Windows key, type Discord, and click the app.";
  const close =
    "Sure! Here is how you can open Discord on your Windows computer: press the Windows key, type Discord, and click the application.";
  const fresh = "Not much! What are you working on today, Olivia?";
  assert.equal(isSubstantiallySimilar(same, prev), true);
  assert.equal(isSubstantiallySimilar(close, prev), true);
  assert.equal(isSubstantiallySimilar(fresh, prev), false);
  assert.equal(normalizeForCompare("Hello, World!"), "hello world");
  assert.ok(textSimilarity(prev, same) >= 0.99);
});

test("short unrelated answers are not flagged as repeats", () => {
  assert.equal(isSubstantiallySimilar("Hey! What's up?", "Hey! What's up?", 0.84), false);
});

test("task memory: latestTask finds completed tasks, latestActiveTask respects conversations", async () => {
  store.clear();
  const done = { ...createTaskRecord({ originalRequest: "Open Discord", conversationId: "conv-a" }), status: "completed" };
  done.completed = ["Open Discord"];
  done.remaining = [];
  await saveTask(done);

  const activeOther = { ...createTaskRecord({ originalRequest: "Open Chrome", conversationId: "conv-b" }) };
  activeOther.remaining = ["Open Chrome"];
  await saveTask(activeOther);

  const latestForA = await latestTask("conv-a");
  assert.ok(latestForA);
  assert.equal(latestForA.status, "completed");

  // "verify it" after a completed task finds the task.
  const latestAny = await latestTask("conv-a");
  assert.equal(latestAny.objective, "Open Discord");

  // conversation isolation: conv-c has no tasks — must not inherit conv-b's active task.
  assert.equal(await latestActiveTask("conv-c"), null);
  const activeForB = await latestActiveTask("conv-b");
  assert.ok(activeForB);
  assert.equal(activeForB.objective, "Open Chrome");
});

test("tasks with no conversationId are still resumable", async () => {
  store.clear();
  const legacy = createTaskRecord({ originalRequest: "Open Notepad" });
  legacy.remaining = ["Open Notepad"];
  await saveTask(legacy);
  const found = await latestActiveTask("brand-new-conversation");
  assert.ok(found);
  assert.equal(found.originalRequest, "Open Notepad");
});
