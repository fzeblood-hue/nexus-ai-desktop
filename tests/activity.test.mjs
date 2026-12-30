import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { buildActivityFeed } from "../src/lib/activity.ts";

const SAMPLE = {
  conversations: [
    {
      id: "c1",
      title: "Roblox helper",
      model_id: "nexus-free",
      provider: "free",
      archived: false,
      created_at: "2026-12-28T10:00:00.000Z",
      updated_at: "2026-12-29T12:00:00.000Z"
    },
    {
      id: "c2",
      title: "",
      model_id: "",
      provider: "qwen",
      archived: true,
      created_at: "2026-12-27T09:00:00.000Z",
      updated_at: "2026-12-27T09:30:00.000Z"
    }
  ],
  messages: [
    { id: "m1", conversation_id: "c1", role: "user", created_at: "2026-12-29T11:59:00.000Z" },
    { id: "m2", conversation_id: "c1", role: "assistant", created_at: "2026-12-29T12:00:00.000Z" },
    { id: "m3", conversation_id: "c2", role: "user", created_at: "2026-12-27T09:30:00.000Z" },
    { id: "m4", conversation_id: "", role: "user", created_at: "2026-12-27T09:30:00.000Z" }
  ],
  projects: [
    {
      id: "p1",
      name: "Website",
      description: "Landing page build",
      created_at: "2026-12-26T08:00:00.000Z",
      updated_at: "2026-12-30T01:00:00.000Z"
    },
    { id: "p2", name: "", description: "", created_at: "2026-12-25T08:00:00.000Z", updated_at: "not-a-date" }
  ],
  project_files: [
    { id: "f1", project_id: "p1" },
    { id: "f2", project_id: "p1" },
    { id: "f3", project_id: "missing" }
  ],
  project_revisions: [
    { id: "r1", project_id: "p1", revision: 3, label: "Add hero", kind: "save", created_at: "2026-12-30T02:00:00.000Z" },
    { id: "r2", project_id: "gone", revision: "2", label: "", kind: "", created_at: "2026-12-29T02:00:00.000Z" },
    { id: "r3", project_id: "p1", revision: 1, label: "bad date", kind: "save", created_at: "yesterday" }
  ],
  project_builds: [
    { id: "b1", project_id: "p1", command: "npm run build", exit_code: 0, ok: true, duration_ms: 1234.6, created_at: "2026-12-30T03:00:00.000Z" },
    { id: "b2", project_id: "p1", command: "npm test", exit_code: 1, ok: false, duration_ms: 88, created_at: "2026-12-30T02:30:00.000Z" }
  ],
  model_capability_checks: [
    {
      id: "k1",
      model_id: "nexus-free-fast",
      status: "ready",
      report: { label: "GREEN - COMPUTER CONTROL READY" },
      tested_at: "2026-12-30T04:00:00.000Z",
      updated_at: "2026-12-30T04:00:00.000Z",
      created_at: "2026-12-30T04:00:00.000Z"
    },
    {
      id: "k2",
      model_id: "broken-model",
      status: "failed",
      report: null,
      tested_at: "",
      updated_at: "2026-12-29T04:00:00.000Z",
      created_at: "2026-12-29T04:00:00.000Z"
    }
  ]
};

test("buildActivityFeed derives a newest-first timeline from existing collections", () => {
  const before = JSON.stringify(SAMPLE);
  const feed = buildActivityFeed(SAMPLE);

  assert.equal(JSON.stringify(SAMPLE), before, "source rows must not be mutated");

  assert.deepEqual(feed.summary, {
    conversations: 2,
    messages: 4,
    projects: 2,
    builds: 2,
    revisions: 3,
    total: 10,
    lastActivityAt: "2026-12-30T04:00:00.000Z"
  });

  // Rows with unparseable or missing timestamps are skipped, not invented.
  assert.equal(feed.activities.length, 10);
  assert.equal(feed.activities.some((a) => a.id === "revision:r3"), false);
  // A bad updated_at falls back to the row's valid created_at.
  const fallbackProject = feed.activities.find((a) => a.id === "project:p2");
  assert.equal(fallbackProject.title, "Untitled project");
  assert.equal(fallbackProject.timestamp, "2026-12-25T08:00:00.000Z");
  assert.equal(fallbackProject.detail, "No files yet");

  const timestamps = feed.activities.map((a) => Date.parse(a.timestamp));
  assert.deepEqual(timestamps, [...timestamps].sort((a, b) => b - a));

  const chat = feed.activities.find((a) => a.id === "chat:c1");
  assert.equal(chat.title, "Roblox helper");
  assert.equal(chat.detail, "2 messages \u00b7 nexus-free");
  assert.equal(chat.href, "/chat/c1");

  const untitled = feed.activities.find((a) => a.id === "chat:c2");
  assert.equal(untitled.title, "Untitled chat");
  assert.equal(untitled.detail, "1 message \u00b7 qwen \u00b7 archived");

  const project = feed.activities.find((a) => a.id === "project:p1");
  assert.equal(project.detail, "2 files \u00b7 Landing page build");
  assert.equal(project.href, "/projects/p1");

  const revision = feed.activities.find((a) => a.id === "revision:r1");
  assert.equal(revision.title, "Revision 3 - Add hero");
  assert.equal(revision.detail, "Website \u00b7 save");

  const fallbackRevision = feed.activities.find((a) => a.id === "revision:r2");
  assert.equal(fallbackRevision.title, "Revision 2");
  assert.equal(fallbackRevision.detail, "Project");

  const okBuild = feed.activities.find((a) => a.id === "build:b1");
  assert.equal(okBuild.title, "npm run build");
  assert.equal(okBuild.detail, "exit 0 \u00b7 1235 ms \u00b7 Website");
  assert.equal(okBuild.status, "ok");

  const failedBuild = feed.activities.find((a) => a.id === "build:b2");
  assert.equal(failedBuild.status, "error");

  const check = feed.activities.find((a) => a.id === "capability:k1");
  assert.equal(check.detail, "GREEN - COMPUTER CONTROL READY");
  assert.equal(check.status, "ok");
  assert.equal(check.href, "/models");

  const failedCheck = feed.activities.find((a) => a.id === "capability:k2");
  assert.equal(failedCheck.status, "error");
});

test("buildActivityFeed tolerates missing, malformed and non-array collections", () => {
  for (const value of [undefined, null, "", 42, {}, "not-an-array"]) {
    const feed = buildActivityFeed({
      conversations: value,
      messages: value,
      projects: value,
      project_files: value,
      project_revisions: value,
      project_builds: value,
      model_capability_checks: value
    });
    assert.deepEqual(feed.activities, []);
    assert.deepEqual(feed.summary, {
      conversations: 0,
      messages: 0,
      projects: 0,
      builds: 0,
      revisions: 0,
      total: 0,
      lastActivityAt: null
    });
  }

  const sparse = buildActivityFeed({
    conversations: [null, "x", [], { id: "only-id" }, { id: "ok", title: "Fine", created_at: "2026-01-01T00:00:00Z" }],
    project_builds: [{ id: "build", created_at: "2026-01-02T00:00:00Z" }],
    model_capability_checks: [{ id: "cap", created_at: "2026-01-03T00:00:00Z" }]
  });
  assert.deepEqual(
    sparse.activities.map((a) => a.id),
    ["capability:cap", "build:build", "chat:ok"]
  );
  assert.equal(sparse.activities.find((a) => a.id === "chat:ok").detail, "0 messages");
  assert.equal(sparse.activities.find((a) => a.id === "build:build").status, "error");
  assert.equal(sparse.activities.find((a) => a.id === "capability:cap").status, "info");
});

test("buildActivityFeed respects the limit without losing summary totals", () => {
  const feed = buildActivityFeed(SAMPLE, 3);
  assert.equal(feed.activities.length, 3);
  assert.equal(feed.summary.total, 10);
  assert.deepEqual(
    feed.activities.map((a) => a.id),
    ["capability:k1", "build:b1", "build:b2"]
  );
  assert.equal(buildActivityFeed(SAMPLE, 0).activities.length, 10);
});

test("activity feed is read-only against the real workspace database", () => {
  const dbPath = fileURLToPath(new URL("../data/nexus-db.json", import.meta.url));
  if (!fs.existsSync(dbPath)) return;
  const before = crypto.createHash("sha256").update(fs.readFileSync(dbPath)).digest("hex");
  const db = JSON.parse(fs.readFileSync(dbPath, "utf8"));
  const userId = db.conversations[0]?.user_id;
  assert.ok(userId, "workspace DB should contain at least one conversation owner");

  const mine = (rows) => (Array.isArray(rows) ? rows.filter((r) => r && r.user_id === userId) : []);
  const feed = buildActivityFeed({
    conversations: mine(db.conversations),
    messages: mine(db.messages),
    projects: mine(db.projects),
    project_files: mine(db.project_files),
    project_revisions: mine(db.project_revisions),
    project_builds: mine(db.project_builds),
    model_capability_checks: mine(db.model_capability_checks)
  });

  assert.equal(feed.summary.conversations, mine(db.conversations).length);
  assert.equal(feed.summary.messages, mine(db.messages).length);
  assert.equal(feed.summary.projects, mine(db.projects).length);
  assert.ok(feed.activities.length > 0, "existing chats should show up in the feed");

  const after = crypto.createHash("sha256").update(fs.readFileSync(dbPath)).digest("hex");
  assert.equal(after, before, "building the activity feed must not touch the chat database file");
});
