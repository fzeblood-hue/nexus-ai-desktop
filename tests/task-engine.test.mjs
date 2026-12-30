import test from "node:test";
import assert from "node:assert/strict";
import { runTask, planSteps, remainingCalls, formatTaskOutcomes } from "../src/lib/task-engine.ts";

function freshTask(remaining) {
  const now = new Date().toISOString();
  return {
    id: "task_test",
    originalRequest: "Open Discord and Chrome",
    objective: "Open Discord and Chrome",
    completed: [],
    remaining,
    currentApp: "",
    lastSuccessfulAction: "",
    errors: [],
    nextPlannedAction: "",
    status: "active",
    createdAt: now,
    updatedAt: now
  };
}

const calls = [
  { tool: "open_app", args: { name: "discord" } },
  { tool: "open_app", args: { name: "chrome" } }
];

test("planSteps builds labels for every call", () => {
  assert.deepEqual(planSteps(calls), ["Open discord", "Open chrome"]);
});

test("runs both steps, verifies, updates memory, completes the task", async () => {
  const task = freshTask(planSteps(calls));
  const ran = [];
  const saved = [];
  const result = await runTask(task, calls, {
    save: (t) => saved.push(JSON.parse(JSON.stringify(t))),
    execute: async (call) => {
      ran.push(call.args.name);
      return { ok: true, summary: `Launched ${call.args.name}`, raw: { ok: true, verified: true } };
    }
  });
  assert.deepEqual(ran, ["discord", "chrome"]);
  assert.equal(result.task.status, "completed");
  assert.deepEqual(result.task.completed, ["Open discord", "Open chrome"]);
  assert.deepEqual(result.task.remaining, []);
  assert.equal(result.task.currentApp, "chrome");
  assert.equal(result.task.lastSuccessfulAction, "Open chrome");
  assert.ok(saved.length >= 2);
  assert.equal(result.cancelled, false);
});

test("a failed step keeps the original objective, records the error and continues", async () => {
  const task = freshTask(planSteps(calls));
  const ran = [];
  const result = await runTask(task, calls, {
    execute: async (call) => {
      ran.push(call.args.name);
      if (call.args.name === "discord") return { ok: false, summary: "discord not installed" };
      return { ok: true, summary: "Launched chrome" };
    }
  });
  assert.deepEqual(ran, ["discord", "chrome"]);
  assert.equal(result.task.originalRequest, "Open Discord and Chrome");
  assert.equal(result.task.objective, "Open Discord and Chrome");
  assert.equal(result.task.status, "failed");
  assert.deepEqual(result.task.completed, ["Open chrome"]);
  assert.deepEqual(result.task.remaining, ["Open discord"]);
  assert.ok(result.task.errors.some((e) => e.includes("discord not installed")));
});

test("a denied step is not marked completed and is reported truthfully", async () => {
  const task = freshTask(planSteps(calls));
  const result = await runTask(task, calls, {
    execute: async (call) =>
      call.args.name === "discord"
        ? { ok: false, denied: true, summary: "denied" }
        : { ok: true, summary: "Launched chrome" }
  });
  assert.equal(result.task.status, "failed");
  assert.deepEqual(result.task.completed, ["Open chrome"]);
  assert.deepEqual(result.task.remaining, ["Open discord"]);
  const report = formatTaskOutcomes(result.task, result.results, result.cancelled);
  assert.match(report, /Finished with an error/);
  assert.match(report, /Remaining \(will retry on resume\): - Open discord/);
});

test("resume skips completed steps and runs only unfinished ones", async () => {
  const task = freshTask(["Open discord", "Open chrome"]);
  task.completed = ["Open discord"];
  task.remaining = ["Open chrome"];
  task.status = "paused";
  const ran = [];
  const result = await runTask(task, calls, {
    execute: async (call) => {
      ran.push(call.args.name);
      return { ok: true, summary: `Launched ${call.args.name}` };
    }
  });
  assert.deepEqual(ran, ["chrome"]);
  assert.equal(result.task.status, "completed");
  assert.deepEqual(result.task.completed, ["Open discord", "Open chrome"]);
});

test("remainingCalls ignores labels that are not in the plan", () => {
  const task = freshTask(["Open discord", "Some step that no longer exists"]);
  const out = remainingCalls(task, calls);
  assert.equal(out.length, 1);
  assert.equal(out[0].args.name, "discord");
});

test("cancel signal stops before the next step and keeps remaining steps", async () => {
  const task = freshTask(planSteps(calls));
  const controller = new AbortController();
  const ran = [];
  const result = await runTask(task, calls, {
    signal: controller.signal,
    execute: async (call) => {
      ran.push(call.args.name);
      controller.abort();
      return { ok: true, summary: `Launched ${call.args.name}` };
    }
  });
  assert.equal(result.cancelled, true);
  assert.deepEqual(ran, ["discord"]);
  assert.equal(result.task.status, "failed");
  assert.ok(result.task.remaining.includes("Open chrome"));
  assert.ok(result.task.errors.includes("Cancelled by user."));
});

test("task state survives a restart through save/load", async () => {
  const task = freshTask(planSteps(calls));
  let stored = null;
  await runTask(task, calls, {
    save: (t) => {
      stored = JSON.parse(JSON.stringify(t));
    },
    execute: async (call) =>
      call.args.name === "discord"
        ? { ok: true, summary: "Launched discord" }
        : { ok: false, summary: "chrome launch failed" }
  });
  // Simulate app restart: reload the persisted record.
  const reloaded = JSON.parse(JSON.stringify(stored));
  assert.equal(reloaded.status, "failed");
  assert.deepEqual(reloaded.completed, ["Open discord"]);
  assert.deepEqual(reloaded.remaining, ["Open chrome"]);
  // Resume after restart only runs the unfinished step.
  const ran = [];
  const res = await runTask(reloaded, calls, {
    execute: async (call) => {
      ran.push(call.args.name);
      return { ok: true, summary: "Launched chrome" };
    }
  });
  assert.deepEqual(ran, ["chrome"]);
  assert.equal(res.task.status, "completed");
});
