/**
 * Read-only activity feed derived from existing workspace rows.
 *
 * Nothing in this module writes to disk or mutates its inputs: the activity
 * panel is a view over conversations, messages, projects, revisions, builds
 * and capability checks that are already stored. Adding the panel therefore
 * never changes the shape of the chat database.
 */

export type ActivityKind = "chat" | "project" | "revision" | "build" | "capability";

export type ActivityStatus = "ok" | "error" | "info";

export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  title: string;
  detail: string;
  timestamp: string;
  href: string | null;
  status: ActivityStatus;
}

export interface ActivitySummary {
  conversations: number;
  messages: number;
  projects: number;
  builds: number;
  revisions: number;
  total: number;
  lastActivityAt: string | null;
}

export interface ActivityData {
  activities: ActivityItem[];
  summary: ActivitySummary;
}

export interface ActivitySources {
  conversations?: unknown;
  messages?: unknown;
  projects?: unknown;
  project_files?: unknown;
  project_revisions?: unknown;
  project_builds?: unknown;
  model_capability_checks?: unknown;
}

type Row = Record<string, unknown>;

export const ACTIVITY_DEFAULT_LIMIT = 200;

function toRows(value: unknown): Row[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is Row => Boolean(row) && typeof row === "object" && !Array.isArray(row));
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 3).trimEnd()}...`;
}

function toIso(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function timeOf(row: Row, ...fields: string[]): string | null {
  for (const field of fields) {
    const iso = toIso(row[field]);
    if (iso) return iso;
  }
  return null;
}

function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

export function buildActivityFeed(sources: ActivitySources, limit = ACTIVITY_DEFAULT_LIMIT): ActivityData {
  const conversations = toRows(sources.conversations);
  const messages = toRows(sources.messages);
  const projects = toRows(sources.projects);
  const files = toRows(sources.project_files);
  const revisions = toRows(sources.project_revisions);
  const builds = toRows(sources.project_builds);
  const checks = toRows(sources.model_capability_checks);

  const projectNames = new Map<string, string>();
  for (const project of projects) {
    const id = text(project.id);
    if (id) projectNames.set(id, text(project.name) || "Untitled project");
  }

  const messagesByConversation = new Map<string, number>();
  for (const message of messages) {
    const cid = text(message.conversation_id);
    if (!cid) continue;
    messagesByConversation.set(cid, (messagesByConversation.get(cid) ?? 0) + 1);
  }

  const filesByProject = new Map<string, number>();
  for (const file of files) {
    const pid = text(file.project_id);
    if (!pid) continue;
    filesByProject.set(pid, (filesByProject.get(pid) ?? 0) + 1);
  }

  const items: ActivityItem[] = [];

  for (const conversation of conversations) {
    const id = text(conversation.id);
    const timestamp = timeOf(conversation, "updated_at", "created_at");
    if (!id || !timestamp) continue;
    const title = text(conversation.title) || "Untitled chat";
    const model = text(conversation.model_id) || text(conversation.provider);
    const count = messagesByConversation.get(id) ?? 0;
    const parts = [plural(count, "message")];
    if (model) parts.push(model);
    if (conversation.archived === true) parts.push("archived");
    items.push({
      id: `chat:${id}`,
      kind: "chat",
      title,
      detail: parts.join(" \u00b7 "),
      timestamp,
      href: `/chat/${id}`,
      status: "info"
    });
  }

  for (const project of projects) {
    const id = text(project.id);
    const timestamp = timeOf(project, "updated_at", "created_at");
    if (!id || !timestamp) continue;
    const title = text(project.name) || "Untitled project";
    const description = text(project.description);
    const fileCount = filesByProject.get(id) ?? 0;
    const parts: string[] = [];
    if (fileCount > 0) parts.push(plural(fileCount, "file"));
    if (description) parts.push(clip(description, 90));
    items.push({
      id: `project:${id}`,
      kind: "project",
      title,
      detail: parts.join(" \u00b7 ") || "No files yet",
      timestamp,
      href: `/projects/${id}`,
      status: "info"
    });
  }

  for (const revision of revisions) {
    const id = text(revision.id);
    const timestamp = toIso(revision.created_at);
    if (!id || !timestamp) continue;
    const projectId = text(revision.project_id);
    const revNumber = typeof revision.revision === "number" ? revision.revision : Number(revision.revision);
    const label = text(revision.label);
    const kind = text(revision.kind);
    const name = projectNames.get(projectId) || "Project";
    const heading = Number.isFinite(revNumber) && revNumber > 0 ? `Revision ${revNumber}` : "Revision";
    items.push({
      id: `revision:${id}`,
      kind: "revision",
      title: label ? `${heading} - ${clip(label, 70)}` : heading,
      detail: kind ? `${name} \u00b7 ${kind}` : name,
      timestamp,
      href: projectId ? `/projects/${projectId}` : null,
      status: "info"
    });
  }

  for (const build of builds) {
    const id = text(build.id);
    const timestamp = toIso(build.created_at);
    if (!id || !timestamp) continue;
    const projectId = text(build.project_id);
    const command = text(build.command);
    const ok = build.ok === true;
    const exitCode = typeof build.exit_code === "number" ? build.exit_code : null;
    const duration = typeof build.duration_ms === "number" ? build.duration_ms : null;
    const parts: string[] = [];
    if (exitCode !== null) parts.push(`exit ${exitCode}`);
    if (duration !== null) parts.push(`${Math.max(0, Math.round(duration))} ms`);
    if (projectId) parts.push(projectNames.get(projectId) || "Project");
    items.push({
      id: `build:${id}`,
      kind: "build",
      title: command ? clip(command, 80) : "Project build",
      detail: parts.join(" \u00b7 ") || (ok ? "succeeded" : "failed"),
      timestamp,
      href: projectId ? `/projects/${projectId}` : null,
      status: ok ? "ok" : "error"
    });
  }

  for (const check of checks) {
    const id = text(check.id);
    const timestamp = timeOf(check, "tested_at", "updated_at", "created_at");
    if (!id || !timestamp) continue;
    const model = text(check.model_id) || "Unknown model";
    const status = text(check.status);
    const report = check.report && typeof check.report === "object" ? (check.report as Row) : null;
    const label = report ? text(report.label) : "";
    const failed = status === "failed" || status === "error" || status === "unsupported";
    items.push({
      id: `capability:${id}`,
      kind: "capability",
      title: `Capability check: ${model}`,
      detail: label || status || "checked",
      timestamp,
      href: "/models",
      status: status === "ready" ? "ok" : failed ? "error" : "info"
    });
  }

  items.sort((a, b) => {
    const diff = Date.parse(b.timestamp) - Date.parse(a.timestamp);
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });

  let lastActivityAt: string | null = null;
  for (const item of items) {
    if (!lastActivityAt || Date.parse(item.timestamp) > Date.parse(lastActivityAt)) {
      lastActivityAt = item.timestamp;
    }
  }

  const safeLimit =
    Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 500) : ACTIVITY_DEFAULT_LIMIT;

  return {
    activities: items.slice(0, safeLimit),
    summary: {
      conversations: conversations.length,
      messages: messages.length,
      projects: projects.length,
      builds: builds.length,
      revisions: revisions.length,
      total: items.length,
      lastActivityAt
    }
  };
}
