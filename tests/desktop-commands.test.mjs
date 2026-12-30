import test from "node:test";
import assert from "node:assert/strict";
import {
  parseDirectDesktopCommands,
  parseDirectDesktopCommand,
  parseCloseAllCommand,
  splitAppNameList,
  summarizeDesktopResult
} from "../src/lib/desktop.ts";
import { stepLabel } from "../src/lib/task-engine.ts";

test("close everything except Roblox and Nexus stays one command and never targets Nexus", () => {
  const calls = parseDirectDesktopCommands("Close everything except Roblox and Nexus");
  assert.deepEqual(calls, [{ tool: "close_app", args: { name: "everything", except: ["roblox", "nexus"] } }]);
});

test("close-all variants parse the same way", () => {
  const want = [{ tool: "close_app", args: { name: "everything", except: ["roblox", "nexus"] } }];
  for (const input of [
    "close all apps except Roblox and Nexus",
    "close everything except for Roblox, Nexus",
    "close all open apps but roblox & nexus",
    "quit everything other than roblox and nexus",
    "Close everything, except Roblox and Nexus!"
  ]) {
    assert.deepEqual(parseDirectDesktopCommands(input), want, input);
  }
  assert.deepEqual(parseDirectDesktopCommands("close everything"), [
    { tool: "close_app", args: { name: "everything" } }
  ]);
  assert.deepEqual(parseDirectDesktopCommands("close all apps"), [
    { tool: "close_app", args: { name: "everything" } }
  ]);
});

test("ordinary multi-app close still splits into one call per app", () => {
  assert.deepEqual(parseDirectDesktopCommands("close chrome and discord"), [
    { tool: "close_app", args: { name: "chrome" } },
    { tool: "close_app", args: { name: "discord" } }
  ]);
  assert.deepEqual(parseDirectDesktopCommand("close notepad"), {
    tool: "close_app",
    args: { name: "notepad" }
  });
});

test("close-all does not hijack unrelated commands", () => {
  assert.equal(parseCloseAllCommand("open everything"), null);
  assert.equal(parseCloseAllCommand("close chrome"), null);
  assert.equal(parseCloseAllCommand("close everything except"), null);
  assert.deepEqual(parseDirectDesktopCommands("open notepad"), [{ tool: "open_app", args: { name: "notepad" } }]);
});

test("exception list splitting sanitizes and dedupes app names", () => {
  assert.deepEqual(splitAppNameList("Roblox, roblox and the Nexus app"), ["Roblox", "Nexus"]);
  assert.deepEqual(splitAppNameList(""), []);
  assert.deepEqual(splitAppNameList("bad<script>, roblox"), ["roblox"]);
});

test("task step label and result summary describe close-all clearly", () => {
  assert.equal(
    stepLabel({ tool: "close_app", args: { name: "everything", except: ["roblox", "nexus"] } }),
    "Close everything except roblox, nexus"
  );
  assert.equal(
    summarizeDesktopResult(
      { tool: "close_app", args: { name: "everything", except: ["roblox", "nexus"] } },
      {
        ok: true,
        mode: "all",
        closedApps: [{ process: "chrome" }, { process: "discord" }, { process: "chrome" }],
        keptOpen: ["roblox", "nexus"]
      }
    ),
    "Closed 2 apps: chrome, discord. Kept roblox, nexus open."
  );
  assert.equal(
    summarizeDesktopResult(
      { tool: "close_app", args: { name: "everything", except: ["roblox", "nexus"] } },
      { ok: true, mode: "all", closedApps: [], keptOpen: ["roblox", "nexus"] }
    ),
    "Nothing else was open to close. Kept roblox, nexus open."
  );
  assert.equal(
    summarizeDesktopResult(
      { tool: "close_app", args: { name: "everything" } },
      { ok: true, mode: "all", closedApps: [{ process: "chrome" }], failed: [{ name: "steam" }] }
    ),
    "Closed 1 app: chrome. Couldn't close: steam."
  );
});
