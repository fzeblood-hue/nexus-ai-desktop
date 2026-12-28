import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Build id of the currently running Next server (`.next/BUILD_ID`). Clients
 * poll this so an open browser tab / desktop window can offer a reload when a
 * newer build is deployed — otherwise the SPA keeps running stale JS forever.
 */
export async function GET() {
  let buildId = "dev";
  try {
    buildId = (await fs.readFile(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8")).trim();
  } catch {
    // dev mode / no build output — keep "dev" so clients skip the check
  }
  return NextResponse.json(
    { buildId },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
