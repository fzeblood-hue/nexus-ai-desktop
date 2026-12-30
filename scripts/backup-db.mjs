/**
 * Snapshot the local Nexus database before any storage/schema work.
 * Usage: node scripts/backup-db.mjs [label]
 * Writes data/backups/nexus-db-<timestamp>[-label].json and prints the
 * collection counts + sha256 so the snapshot can be verified before restore.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const source = path.join(root, "data", "nexus-db.json");
const backupDir = path.join(root, "data", "backups");
const label = (process.argv[2] || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 40);
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const target = path.join(backupDir, `nexus-db-${stamp}${label ? `-${label}` : ""}.json`);

if (!fs.existsSync(source)) {
  console.error(`No database found at ${source}`);
  process.exit(1);
}
const raw = fs.readFileSync(source);
let parsed;
try {
  parsed = JSON.parse(raw.toString("utf8"));
} catch (err) {
  console.error(`Database is not valid JSON — backup aborted: ${err.message}`);
  process.exit(1);
}

fs.mkdirSync(backupDir, { recursive: true });
if (fs.existsSync(target)) {
  console.error(`Refusing to overwrite existing backup ${target}`);
  process.exit(1);
}
fs.writeFileSync(target, raw, { flag: "wx" });

const sha256 = crypto.createHash("sha256").update(raw).digest("hex");
const verify = crypto.createHash("sha256").update(fs.readFileSync(target)).digest("hex");
if (sha256 !== verify) {
  console.error("Backup verification failed — checksum mismatch");
  process.exit(1);
}
console.log(`Backup: ${target}`);
console.log(`Bytes: ${raw.length}`);
console.log(`SHA-256: ${sha256}`);
const counts = Object.entries(parsed)
  .filter(([, value]) => Array.isArray(value))
  .map(([key, value]) => `${key}=${value.length}`)
  .join(" ");
console.log(`Collections: ${counts}`);
