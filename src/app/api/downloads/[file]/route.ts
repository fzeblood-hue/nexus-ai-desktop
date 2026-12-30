import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { findInstaller, installerPartNames, UPDATE_FEED_FILE, type InstallerArtifact } from "@/lib/installers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ file: string }> };

interface ResolvedSource {
  paths: string[];
  sizeBytes: number;
}

/**
 * Prefer a complete local build in public/downloads when present (dev
 * machines), otherwise read the committed chunks in installer-parts/ and
 * stream them back as one file.
 */
function resolveSource(artifact: InstallerArtifact): ResolvedSource | { error: string; status: number } {
  const fullPath = path.join(process.cwd(), "public", "downloads", artifact.name);
  if (existsSync(fullPath)) {
    const stat = statSync(fullPath);
    if (stat.isFile() && stat.size === artifact.sizeBytes) {
      return { paths: [fullPath], sizeBytes: stat.size };
    }
  }

  const paths: string[] = [];
  let total = 0;
  for (const part of installerPartNames(artifact.name, artifact.parts)) {
    const partPath = path.join(process.cwd(), "installer-parts", part);
    if (!existsSync(partPath)) {
      return { error: "Installer files are not available on this server", status: 404 };
    }
    const stat = statSync(partPath);
    if (!stat.isFile()) {
      return { error: "Installer files are not available on this server", status: 404 };
    }
    total += stat.size;
    paths.push(partPath);
  }
  if (total !== artifact.sizeBytes) {
    return { error: "Installer files failed integrity check", status: 500 };
  }
  return { paths, sizeBytes: total };
}

function headersFor(artifact: InstallerArtifact, sizeBytes: number): Headers {
  return new Headers({
    "Content-Type": "application/octet-stream",
    "Content-Disposition": `attachment; filename="${artifact.name}"`,
    "Content-Length": String(sizeBytes),
    "Cache-Control": "public, max-age=3600",
    "X-Content-Type-Options": "nosniff"
  });
}

async function* readSequential(paths: string[]): AsyncGenerator<Buffer> {
  for (const filePath of paths) {
    const stream = createReadStream(filePath);
    for await (const chunk of stream) {
      yield chunk as Buffer;
    }
  }
}

/**
 * electron-updater generic feed manifest. The committed copy in updates/ is
 * what Render serves; public/downloads/ is preferred locally when present.
 */
function resolveUpdateFeed(): { body: string } | { error: string; status: number } {
  const candidates = [
    path.join(process.cwd(), "public", "downloads", UPDATE_FEED_FILE),
    path.join(process.cwd(), "updates", UPDATE_FEED_FILE)
  ];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      return { body: readFileSync(candidate, "utf8") };
    } catch {
      return { error: "Update feed is not readable on this server", status: 500 };
    }
  }
  return { error: "Update feed is not available on this server", status: 404 };
}

function updateFeedHeaders(body: string): Headers {
  return new Headers({
    "Content-Type": "text/yaml; charset=utf-8",
    "Content-Length": String(Buffer.byteLength(body, "utf8")),
    "Cache-Control": "no-store, max-age=0",
    "X-Content-Type-Options": "nosniff"
  });
}

export async function GET(_request: Request, { params }: Params) {
  const { file } = await params;
  if (file === UPDATE_FEED_FILE) {
    const feed = resolveUpdateFeed();
    if ("error" in feed) return NextResponse.json({ error: feed.error }, { status: feed.status });
    return new Response(feed.body, { status: 200, headers: updateFeedHeaders(feed.body) });
  }

  const artifact = findInstaller(file);
  if (!artifact) return NextResponse.json({ error: "Installer not found" }, { status: 404 });

  const source = resolveSource(artifact);
  if ("error" in source) return NextResponse.json({ error: source.error }, { status: source.status });

  const stream = Readable.toWeb(Readable.from(readSequential(source.paths))) as ReadableStream<Uint8Array>;
  return new Response(stream, { status: 200, headers: headersFor(artifact, source.sizeBytes) });
}

export async function HEAD(_request: Request, { params }: Params) {
  const { file } = await params;
  if (file === UPDATE_FEED_FILE) {
    const feed = resolveUpdateFeed();
    if ("error" in feed) return new Response(null, { status: feed.status });
    return new Response(null, { status: 200, headers: updateFeedHeaders(feed.body) });
  }

  const artifact = findInstaller(file);
  if (!artifact) return new Response(null, { status: 404 });

  const source = resolveSource(artifact);
  if ("error" in source) return new Response(null, { status: source.status });

  return new Response(null, { status: 200, headers: headersFor(artifact, source.sizeBytes) });
}
