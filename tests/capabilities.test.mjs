import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCapabilityReport,
  capabilityConfigHash,
  parseToolProbe,
  untestedReport,
  PROBE_VALUE
} from "../src/lib/capabilities.ts";

const FENCED = "```nexus-tool\n" + JSON.stringify({ tool: "capability_probe", args: { value: PROBE_VALUE } }) + "\n```";

test("parseToolProbe accepts a correctly formed fenced nexus-tool call", () => {
  const r = parseToolProbe(FENCED);
  assert.equal(r.ok, true);
  assert.equal(r.tool, "capability_probe");
  assert.equal(r.args.value, "NEXUS_OK");
});

test("parseToolProbe accepts bare JSON and stringified args, rejects prose-only replies", () => {
  const bare = parseToolProbe(JSON.stringify({ name: "capability_probe", arguments: JSON.stringify({ value: "NEXUS_OK" }) }));
  assert.equal(bare.ok, true);
  assert.equal(parseToolProbe("Sure! I can call tools if you'd like.").ok, false);
  assert.equal(parseToolProbe("").ok, false);
});

test("parseToolProbe rejects wrong tool name or wrong argument value", () => {
  const wrongTool = parseToolProbe("```nexus-tool\n{\"tool\":\"write_file\",\"args\":{\"value\":\"NEXUS_OK\"}}\n```");
  assert.equal(wrongTool.ok, false);
  const wrongValue = parseToolProbe("```nexus-tool\n{\"tool\":\"capability_probe\",\"args\":{\"value\":\"NOPE\"}}\n```");
  assert.equal(wrongValue.ok, false);
  assert.match(wrongValue.reason, /Wrong argument value/);
  const noArgs = parseToolProbe("```nexus-tool\n{\"tool\":\"capability_probe\"}\n```");
  assert.equal(noArgs.ok, false);
});

test("buildCapabilityReport: unavailable provider is RED", () => {
  const r = buildCapabilityReport({
    modelId: "gpt-5",
    available: false,
    declared: ["chat", "tools", "vision"],
    configHash: "h",
    toolProtocolVerified: false
  });
  assert.equal(r.status, "unsupported");
  assert.equal(r.color, "red");
  assert.equal(r.label, "RED — UNSUPPORTED OR FAILED");
  assert.equal(r.flags.toolCalling, false);
  assert.equal(r.flags.vision, false);
});

test("buildCapabilityReport: probe error is RED, not GRAY", () => {
  const r = buildCapabilityReport({
    modelId: "x",
    available: true,
    declared: ["chat", "tools"],
    configHash: "h",
    toolProtocolVerified: false,
    probeError: "401 Unauthorized"
  });
  assert.equal(r.status, "unsupported");
  assert.equal(r.color, "red");
});

test("buildCapabilityReport: no tool call is GRAY with no computer flags", () => {
  const r = buildCapabilityReport({
    modelId: "x",
    available: true,
    declared: ["chat", "tools"],
    configHash: "h",
    gotText: true,
    toolProtocolVerified: false,
    probeDetail: "Reply did not contain a nexus-tool call"
  });
  assert.equal(r.status, "none");
  assert.equal(r.color, "gray");
  assert.equal(r.flags.text, true);
  assert.equal(r.flags.toolCalling, false);
  assert.equal(r.flags.powershell, false);
  assert.equal(r.flags.computerInteraction, false);
});

test("buildCapabilityReport: verified tool call without desktop execution is YELLOW", () => {
  const r = buildCapabilityReport({
    modelId: "x",
    available: true,
    declared: ["chat", "tools", "vision", "long-context"],
    configHash: "h",
    gotText: true,
    toolProtocolVerified: true,
    desktop: { verified: false, detail: "Desktop test not run." }
  });
  assert.equal(r.status, "limited");
  assert.equal(r.color, "yellow");
  assert.equal(r.label, "YELLOW — LIMITED COMPUTER CONTROL");
  assert.equal(r.flags.toolCalling, true);
  assert.equal(r.flags.fileAnalysis, true);
  assert.equal(r.flags.vision, true);
  assert.equal(r.flags.powershell, false);
  assert.equal(r.flags.appLaunch, false);
  assert.equal(r.flags.computerInteraction, false);
  assert.equal(r.flags.autonomousMultiStep, false);
});

test("buildCapabilityReport: tool call plus real desktop execution is GREEN", () => {
  const r = buildCapabilityReport({
    modelId: "x",
    available: true,
    declared: ["chat", "tools"],
    configHash: "h",
    gotText: true,
    toolProtocolVerified: true,
    desktop: { verified: true, detail: "system_info + PowerShell executed" },
    lastTestedAt: "2026-12-29T00:00:00.000Z"
  });
  assert.equal(r.status, "ready");
  assert.equal(r.color, "green");
  assert.equal(r.label, "GREEN — COMPUTER CONTROL READY");
  assert.equal(r.flags.powershell, true);
  assert.equal(r.flags.appLaunch, true);
  assert.equal(r.flags.computerInteraction, true);
  assert.equal(r.flags.autonomousMultiStep, true);
  assert.equal(r.lastTestedAt, "2026-12-29T00:00:00.000Z");
  assert.ok(r.limitations.some((l) => /UAC/.test(l)));
});

test("untestedReport: available models are untested GRAY, never claimed capable", () => {
  const r = untestedReport({
    modelId: "x",
    available: true,
    declared: ["chat", "tools", "vision"],
    configHash: "h"
  });
  assert.equal(r.status, "untested");
  assert.equal(r.color, "gray");
  assert.equal(r.flags.text, true);
  assert.equal(r.flags.vision, true);
  assert.equal(r.flags.toolCalling, false);
  assert.equal(r.flags.computerInteraction, false);
  assert.equal(r.toolProtocolVerified, false);
  const unavailable = untestedReport({ modelId: "y", available: false, declared: ["chat"], configHash: "h" });
  assert.equal(unavailable.status, "unsupported");
  assert.equal(unavailable.color, "red");
});

test("capabilityConfigHash changes when access path or declared capabilities change", () => {
  const base = { modelId: "x", provider: "google", declared: ["chat", "tools"], access: "key", desktopVersion: "1.0.0" };
  const h1 = capabilityConfigHash(base);
  const h2 = capabilityConfigHash({ ...base, access: "relay" });
  const h3 = capabilityConfigHash({ ...base, declared: ["chat"] });
  const h4 = capabilityConfigHash({ ...base, desktopVersion: "1.0.1" });
  assert.notEqual(h1, h2);
  assert.notEqual(h1, h3);
  assert.notEqual(h1, h4);
  assert.equal(h1, capabilityConfigHash({ ...base }));
});
