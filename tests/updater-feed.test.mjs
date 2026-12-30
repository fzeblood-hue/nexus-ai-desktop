import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { INSTALLER_ARTIFACTS, INSTALLER_VERSION, UPDATE_FEED_FILE } from "../src/lib/installers.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readFeed() {
  return fs.readFileSync(path.join(root, "updates", UPDATE_FEED_FILE), "utf8");
}

function feedField(feed, name) {
  const match = feed.match(new RegExp(`^${name}:\\s*(.+)$`, "m"));
  return match ? match[1].trim().replace(/^['"]|['"]$/g, "") : null;
}

test("update feed matches the installer version, artifact, size and sha512", () => {
  const feed = readFeed();
  assert.equal(feedField(feed, "version"), INSTALLER_VERSION);
  assert.equal(feedField(feed, "path"), `Nexus-AI-Desktop-Setup-${INSTALLER_VERSION}.exe`);
  const installer = INSTALLER_ARTIFACTS.find((a) => a.kind === "installer");
  assert.ok(installer, "installer artifact exists");
  assert.equal(feedField(feed, "path"), installer.name);

  const fileMatch = feed.match(/-\s*url:\s*(.+)\r?\n\s*sha512:\s*(.+)\r?\n\s*size:\s*(\d+)/);
  assert.ok(fileMatch, "feed files entry has url, sha512 and size");
  assert.equal(fileMatch[1].trim(), installer.name);
  assert.equal(fileMatch[2].trim(), feedField(feed, "sha512"));
  assert.equal(Number(fileMatch[3]), installer.sizeBytes);

  const hash = crypto.createHash("sha512");
  for (let i = 1; i <= installer.parts; i++) {
    hash.update(fs.readFileSync(path.join(root, "installer-parts", `${installer.name}.part${i}`)));
  }
  assert.equal(feedField(feed, "sha512"), hash.digest("base64"));
});

test("every installer artifact is split into parts that add up to its exact size", () => {
  for (const artifact of INSTALLER_ARTIFACTS) {
    assert.equal(artifact.parts, Math.ceil(artifact.sizeBytes / (64 * 1024 * 1024)), `${artifact.name} part count`);
    let total = 0;
    for (let i = 1; i <= artifact.parts; i++) {
      const part = path.join(root, "installer-parts", `${artifact.name}.part${i}`);
      assert.ok(fs.existsSync(part), `${artifact.name} part ${i} exists`);
      total += fs.statSync(part).size;
    }
    assert.equal(total, artifact.sizeBytes, `${artifact.name} chunk sum`);
  }
});

test("desktop build is configured to publish the generic feed the site serves", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "desktop", "package.json"), "utf8"));
  assert.equal(pkg.version, INSTALLER_VERSION);
  assert.ok(Array.isArray(pkg.build.publish) && pkg.build.publish.length > 0, "publish config exists");
  const feed = pkg.build.publish.find((p) => p.provider === "generic");
  assert.ok(feed, "generic publish provider configured");
  assert.match(feed.url, /^https:\/\/.+\/api\/downloads$/);
  assert.ok(pkg.build.files.includes("updater.js"), "updater.js is bundled in the asar");
  assert.ok(pkg.build.files.includes("main.js"), "main.js is bundled in the asar");
  assert.ok(pkg.dependencies && pkg.dependencies["electron-updater"], "electron-updater is a runtime dependency");
});
