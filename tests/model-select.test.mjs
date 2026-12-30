import test from "node:test";
import assert from "node:assert/strict";
import {
  isFreeBadge,
  modelIsFree,
  modelBlockedInFreeMode,
  rankFreeModels,
  pickBestFreeModel,
  looksLikeComputerControlRequest,
  likelyNeedsElevationCommand,
  likelyNeedsElevationApp
} from "../src/lib/model-select.ts";

const models = [
  {
    id: "paid-key",
    provider: "openai",
    name: "Paid GPT",
    capabilities: ["chat", "tools", "vision"],
    available: true,
    free: { badge: "paid", blockedInFreeMode: true }
  },
  {
    id: "free-fast-novision",
    provider: "free",
    name: "Fast Free",
    capabilities: ["chat", "streaming"],
    available: true,
    free: { badge: "free", blockedInFreeMode: false }
  },
  {
    id: "free-limited-tools",
    provider: "google",
    name: "Gemini Free Tier",
    capabilities: ["chat", "tools", "vision"],
    available: true,
    free: { badge: "free-limited", blockedInFreeMode: false }
  },
  {
    id: "local-tools",
    provider: "ollama",
    name: "Qwen Local",
    capabilities: ["chat", "tools"],
    available: true,
    local: true,
    free: { badge: "free-local", blockedInFreeMode: false, local: true }
  },
  {
    id: "trial-credits",
    provider: "anthropic",
    name: "Trial Claude",
    capabilities: ["chat", "tools"],
    available: true,
    free: { badge: "free-trial", blockedInFreeMode: true }
  },
  {
    id: "offline-free",
    provider: "nvidia",
    name: "Nemotron offline",
    capabilities: ["chat", "tools"],
    available: false,
    free: { badge: "free-limited", blockedInFreeMode: false }
  }
];

test("free badge helpers are honest about paid and trial access", () => {
  assert.equal(isFreeBadge("free"), true);
  assert.equal(isFreeBadge("free-local"), true);
  assert.equal(isFreeBadge("free-limited"), true);
  assert.equal(isFreeBadge("free-trial"), false);
  assert.equal(isFreeBadge("paid"), false);
  assert.equal(modelIsFree(models[2]), true);
  assert.equal(modelIsFree(models[0]), false);
  assert.equal(modelBlockedInFreeMode(models[0]), true);
  assert.equal(modelBlockedInFreeMode(models[4]), true);
  assert.equal(modelBlockedInFreeMode(models[2]), false);
});

test("rankFreeModels never includes paid, trial, unavailable or non-tool models when tools are required", () => {
  const ranked = rankFreeModels(models, { requiresTools: true });
  assert.deepEqual(ranked.map((r) => r.model.id).sort(), ["free-limited-tools", "local-tools"]);
  const all = rankFreeModels(models, {});
  assert.ok(!all.some((r) => ["paid-key", "trial-credits", "offline-free"].includes(r.model.id)));
});

test("capability beats speed: a tool-capable free model outranks a faster chat-only model", () => {
  const pick = pickBestFreeModel(models, { requiresTools: true });
  assert.ok(pick);
  assert.ok(["free-limited-tools", "local-tools"].includes(pick.id));
  assert.ok(pick.capabilities.includes("tools"));
});

test("local preference, free-model preference and explicit override influence the pick", () => {
  assert.equal(pickBestFreeModel(models, { preferLocal: true })?.id, "local-tools");
  assert.equal(pickBestFreeModel(models, { preferredFree: "free-fast-novision" })?.id, "free-fast-novision");
  const override = pickBestFreeModel(models, { requiresTools: true, override: "local-tools" });
  assert.equal(override?.id, "local-tools");
  // Override cannot smuggle in a paid or trial model.
  const blocked = pickBestFreeModel(models, { override: "paid-key" });
  assert.notEqual(blocked?.id, "paid-key");
  const blockedTrial = pickBestFreeModel(models, { override: "trial-credits" });
  assert.notEqual(blockedTrial?.id, "trial-credits");
});

test("pickBestFreeModel returns null when no free model is available", () => {
  assert.equal(pickBestFreeModel([models[0], models[4], models[5]], {}), null);
});

test("looksLikeComputerControlRequest detects real desktop requests but not ordinary coding chatter", () => {
  assert.equal(looksLikeComputerControlRequest("open notepad"), true);
  assert.equal(looksLikeComputerControlRequest("take a screenshot"), true);
  assert.equal(looksLikeComputerControlRequest("run powershell command Get-Process"), true);
  assert.equal(looksLikeComputerControlRequest("restart the Windows service Spooler"), true);
  assert.equal(looksLikeComputerControlRequest("launch chrome on my pc"), true);
  assert.equal(looksLikeComputerControlRequest("write a python script that sorts a list"), false);
  assert.equal(looksLikeComputerControlRequest("explain how binary search works"), false);
  assert.equal(looksLikeComputerControlRequest(""), false);
});

test("likelyNeedsElevation helpers mirror the desktop privilege analyzer for UI hints", () => {
  assert.equal(likelyNeedsElevationCommand("sc stop wuauserv"), true);
  assert.equal(likelyNeedsElevationCommand("Set-Service -Name Spooler -StartupType Manual"), true);
  assert.equal(likelyNeedsElevationCommand("reg add HKLM\\Software\\Test /v X /d 1"), true);
  assert.equal(likelyNeedsElevationCommand("Get-ChildItem C:\\Users"), false);
  assert.equal(likelyNeedsElevationCommand("Write-Output hello"), false);
  assert.equal(likelyNeedsElevationApp("regedit"), true);
  assert.equal(likelyNeedsElevationApp("services.msc"), true);
  assert.equal(likelyNeedsElevationApp("notepad"), false);
});
