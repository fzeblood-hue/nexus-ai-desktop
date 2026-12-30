import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import {
  isValidModel,
  sanitizeMessages,
  fitMessagesToBudget,
  sanitizeTemperature,
  sanitizeMaxTokens,
  type IncomingMessage
} from "@/lib/validation";
import {
  getModel,
  isModelAvailable,
  isRelayed,
  fallbackModels,
  freeAccessFor,
  isBlockedInFreeMode,
  isOllamaServerConfigured,
  ollamaModelDef,
  publicModelList,
  sanitizeOllamaTag,
  type ModelDef
} from "@/lib/providers/registry";
import { streamModel } from "@/lib/providers/adapters";
import { buildSystemPrompt } from "@/lib/instructions";
import { projectDir } from "@/lib/projects";
import { titleFromMessage } from "@/lib/utils";
import { detectConversationIntent, isSubstantiallySimilar } from "@/lib/repetition";
import { pickBestFreeModel, type SelectableModel } from "@/lib/model-select";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const requestStartedAt = Date.now();
  // 1. Authenticate
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 2. Rate limit per user
  const rl = rateLimit(`chat:${user.id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Slow down and try again shortly." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) } }
    );
  }

  // 3. Validate body
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const requestedModelId = body.model;
  if (!isValidModel(requestedModelId)) {
    return NextResponse.json({ error: "Unknown model" }, { status: 400 });
  }
  const requestedDef = getModel(requestedModelId)!;

  // FREE MODE + auto free selection are stored per-account and enforced here —
  // never trusted from the client.
  const { data: prefsRow } = await supabase
    .from("user_preferences")
    .select("free_mode, auto_free_select, free_model_preference, local_model_preference")
    .eq("user_id", user.id)
    .maybeSingle();
  const freeMode = prefsRow?.free_mode === true;
  const autoFreeSelect = prefsRow?.auto_free_select === true;
  const preferredFree = typeof prefsRow?.free_model_preference === "string" ? prefsRow.free_model_preference : null;
  const preferredLocalTag = sanitizeOllamaTag(String(prefsRow?.local_model_preference ?? ""));
  const localOllamaBridge = body.localOllama === true;
  const localHandshake = body.localHandshake === true;

  // Local Ollama tags installed on the user's desktop (client-reported; only
  // ever used when the desktop bridge is present and valid tags are enforced).
  const reportedLocalTags: string[] = [];
  if (localOllamaBridge && Array.isArray(body.localModels)) {
    for (const raw of body.localModels.slice(0, 40)) {
      const tag = sanitizeOllamaTag(String(raw ?? ""));
      if (tag && !reportedLocalTags.includes(tag)) reportedLocalTags.push(tag);
    }
  }

  const selectable: SelectableModel[] = publicModelList().map((m) => ({
    id: m.id,
    provider: m.provider,
    name: m.name,
    capabilities: m.capabilities,
    available: m.available,
    free: m.free
  }));
  if (localOllamaBridge || isOllamaServerConfigured()) {
    for (const tag of reportedLocalTags) {
      const def = ollamaModelDef(tag);
      if (!def) continue;
      selectable.push({
        id: def.id,
        provider: "ollama",
        name: def.name,
        capabilities: def.capabilities,
        available: true,
        local: true,
        free: freeAccessFor(def)
      });
    }
  }

  let modelDef: ModelDef = requestedDef;
  let autoSwitched = false;
  let autoNote = "";
  const canUseModel = (m: ModelDef): boolean =>
    isModelAvailable(m) || (m.provider === "ollama" && localOllamaBridge);

  if (autoFreeSelect && (isBlockedInFreeMode(requestedDef) && freeMode || !canUseModel(requestedDef))) {
    const localOverride =
      preferredLocalTag && reportedLocalTags.includes(preferredLocalTag)
        ? `ollama:${preferredLocalTag}`
        : null;
    const pick = pickBestFreeModel(selectable, {
      requiresTools: body.desktop === true,
      preferredFree,
      preferLocal: Boolean(preferredLocalTag),
      override: localOverride
    });
    if (pick && pick.id !== requestedDef.id) {
      modelDef = getModel(pick.id)!;
      autoSwitched = true;
      autoNote = `Auto-selected free model ${modelDef.name}`;
    }
  }

  if (freeMode && isBlockedInFreeMode(modelDef)) {
    const alternatives = selectable
      .filter((m) => m.available && m.free?.blockedInFreeMode === false)
      .slice(0, 4)
      .map((m) => ({ id: m.id, name: m.name, badge: m.free?.badge }));
    return NextResponse.json(
      {
        error: `FREE MODE is on — ${modelDef.name} would use paid (or trial-credit) inference, so Nexus blocked the request. Pick a free model or turn FREE MODE off in Settings → Free Models.`,
        code: "FREE_MODE_BLOCKED",
        model: modelDef.id,
        alternatives
      },
      { status: 403 }
    );
  }

  if (!canUseModel(modelDef)) {
    if (modelDef.provider === "ollama") {
      return NextResponse.json(
        { error: `${modelDef.name} runs locally through Ollama. Start Ollama on this computer and open Nexus in the desktop app (or configure OLLAMA_BASE_URL on a self-hosted server).` },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: `${modelDef.name} is not configured on this server.` },
      { status: 503 }
    );
  }
  const model = modelDef;

  const messages = sanitizeMessages(body.messages);
  if (!messages || messages[messages.length - 1]?.role !== "user") {
    return NextResponse.json({ error: "Invalid messages payload" }, { status: 400 });
  }

  const temperature = sanitizeTemperature(body.temperature);
  const maxTokens = sanitizeMaxTokens(body.maxTokens) ?? 8192;
  const regenerate = body.regenerate === true;
  const autoContinue = body.autoContinue !== false;
  const promptOptions = {
    jailbreak: typeof body.jailbreak === "boolean" ? body.jailbreak : undefined,
    mode: body.mode === "plan" ? ("plan" as const) : ("build" as const),
    think: body.think === "high" ? ("high" as const) : body.think === "low" ? ("low" as const) : ("medium" as const),
    desktop: body.desktop === true,
    customInstructions:
      typeof body.customInstructions === "string"
        ? body.customInstructions.slice(0, 75000)
        : undefined
  };

  // 4. Resolve or create the conversation — server derives user_id, never trusts client
  let conversationId: string | undefined;
  if (typeof body.conversationId === "string" && body.conversationId.length > 0) {
    const { data: convo } = await supabase
      .from("conversations")
      .select("id")
      .eq("id", body.conversationId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!convo) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }
    conversationId = convo.id;
  } else {
    const firstUser = messages.find((m) => m.role === "user");
    const { data: created, error: createErr } = await supabase
      .from("conversations")
      .insert({
        user_id: user.id,
        title: titleFromMessage(firstUser?.content ?? ""),
        model_id: modelDef.id,
        provider: modelDef.provider
      })
      .select("id")
      .single();
    if (createErr || !created) {
      return NextResponse.json({ error: "Failed to create conversation" }, { status: 500 });
    }
    conversationId = created.id;
  }

  // 5. Persist user message (skip on regenerate — already stored)
  if (!regenerate) {
    const lastUser = messages[messages.length - 1];
    // A client retry after a dropped connection can deliver the same message
    // twice — skip the duplicate instead of stacking it in the conversation.
    const { data: previous } = await supabase
      .from("messages")
      .select("role, content, created_at")
      .eq("conversation_id", conversationId)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const justNow = previous?.created_at
      ? Date.now() - new Date(String(previous.created_at)).getTime() < 30_000
      : false;
    const duplicate =
      Boolean(previous) && previous?.role === "user" && previous?.content === lastUser.content && justNow;
    if (!duplicate) {
      const { error: msgErr } = await supabase.from("messages").insert({
        conversation_id: conversationId,
        user_id: user.id,
        role: "user",
        content: lastUser.content,
        attachments: (lastUser.images ?? []).map((src) => ({ type: "image", src }))
      });
      if (msgErr) {
        return NextResponse.json({ error: "Failed to save message" }, { status: 500 });
      }
    }
  } else {
    // Delete the previous assistant message we're regenerating over.
    const { data: lastAssistant } = await supabase
      .from("messages")
      .select("id")
      .eq("conversation_id", conversationId)
      .eq("user_id", user.id)
      .eq("role", "assistant")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lastAssistant) {
      await supabase.from("messages").delete().eq("id", lastAssistant.id).eq("user_id", user.id);
    }
    // Edit-and-resend: the last user message was rewritten on the client, so
    // update the stored copy instead of leaving the stale text behind.
    if (body.editedUser === true) {
      const edited = messages[messages.length - 1];
      const { data: lastUser } = await supabase
        .from("messages")
        .select("id")
        .eq("conversation_id", conversationId)
        .eq("user_id", user.id)
        .eq("role", "user")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (lastUser) {
        await supabase
          .from("messages")
          .update({
            content: edited.content,
            attachments: (edited.images ?? []).map((src) => ({ type: "image", src }))
          })
          .eq("id", lastUser.id)
          .eq("user_id", user.id);
      }
    }
  }

  // 6. Fetch custom instructions (server-side only)
  const { data: instructions } = await supabase
    .from("custom_instructions")
    .select("about_you, response_style, response_length, tone, language")
    .eq("user_id", user.id)
    .maybeSingle();

  // Resolve the attached project file (name + folder + existing files) so the model
  // can build into it and open its files/folder when asked.
  let projectName = typeof body.projectName === "string" ? body.projectName.trim().slice(0, 80) : "";
  let projectDirPath = "";
  let projectFiles: string[] = [];
  let projectResolved = false;
  const projectId = typeof body.projectId === "string" ? body.projectId : "";
  if (projectId) {
    const { data: proj } = await supabase
      .from("projects")
      .select("id, name")
      .eq("id", projectId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (proj) {
      projectResolved = true;
      projectName = String(proj.name);
      projectDirPath = projectDir(projectId) ?? "";
      // Attaching a project to a chat files the chat inside that project so it
      // shows under the project in the sidebar and project page.
      await supabase
        .from("conversations")
        .update({ project_id: projectId })
        .eq("id", conversationId)
        .eq("user_id", user.id);
      const { data: pf } = await supabase
        .from("project_files")
        .select("path")
        .eq("project_id", projectId)
        .eq("user_id", user.id)
        .order("path", { ascending: true })
        .limit(200);
      projectFiles = (pf ?? []).map((f) => String(f.path));
    }
  }

  let systemPrompt = buildSystemPrompt(instructions, {
    ...promptOptions,
    webTools: true,
    project: projectResolved
  });

  if (projectName) {
    const folderLine = projectDirPath ? `\nProject folder on this computer: ${projectDirPath}` : "";
    const filesLine = projectFiles.length
      ? `\nFiles already saved in the project (${projectFiles.length}): ${projectFiles.slice(0, 80).join(", ")}`
      : "\nNo files saved in the project yet.";
    systemPrompt += `\n\n## Active project file: ${projectName}${folderLine}${filesLine}\nThe user attached this project file to the chat. Every code block you write is saved into that project automatically. Rules:\n- Put each file in its own fenced code block whose info string ends with the relative file path — e.g. \`\`\`html index.html or \`\`\`tsx src/App.tsx.\n- For websites, ship a complete runnable index.html (inline CSS/JS is fine for single-file builds; separate files when it grows).\n- For apps, include every file needed to run it (package.json, configs, entry files) with clear relative paths.\n- Reference sibling files by relative path and keep each file complete — no placeholders.\n- On follow-up changes, rewrite the affected file in full so the saved copy stays current.\n- When the user asks to open, preview, show or run the project's file, site, app or folder, DO IT with a tool call instead of telling them to do it themselves. Emit a nexus-tool block: open_path with the absolute path of the file (e.g. \`${projectDirPath ? projectDirPath.replace(/\\/g, "\\\\") + "\\\\index.html" : "<project folder>\\index.html"}\`) opens it in the browser, and open_path with the project folder opens it in Explorer. open_external opens a URL.\n- You can also read, write, search, delete and run commands in the project via nexus-tool blocks at any time; every action is shown to the user for approval.\n- After you build or change the project's page (index.html or any .html file), Nexus automatically renders a live interactive preview card of that page inside the chat when the turn ends. Do NOT call open_path or open_external to show/preview the page — only open it in a browser when the user explicitly asks you to open it in Chrome / their browser. Prefer write_project_file for creating/updating project files, search_project_files to find code, and run_project_command to install dependencies, build, test or run the project — iterate until it actually works, then report what you ran and what happened.\n- NEVER stop with a plan or promise of future work (\"writing those now\", \"stylesheet next\", \"then launch\") — if files or steps remain, call the next tool in the same message. Build every file first, then verify by running/building/opening it with a tool, and only say it's done when the result proves it works.`;
  }
  if (promptOptions.desktop) {
    systemPrompt +=
      "\n\n## FINAL REMINDER — COMPUTER CONTROL IS ACTIVE\nYou are running inside the Nexus AI Desktop app with computer control enabled by the user. You CAN open apps, open websites, run commands, read/write files, take screenshots and inspect the computer by emitting a ```nexus-tool JSON block. Do NOT refuse with \"I can't control your computer\" — emit the tool block instead. Example — user: 'open google' → write a short sentence then:\n```nexus-tool\n{\"tool\":\"open_external\",\"args\":{\"url\":\"https://www.google.com\"}}\n```";
  }

  if (typeof body.taskContext === "string" && body.taskContext.trim()) {
    systemPrompt += `\n\n${body.taskContext.trim().slice(0, 8000)}`;
  }

  // Local Ollama models running on the user's desktop: the server cannot reach
  // the user's localhost, so it persists the turn context and hands the
  // prepared system prompt back to the desktop bridge for local streaming.
  if (modelDef.provider === "ollama" && !isOllamaServerConfigured()) {
    if (!localHandshake) {
      return NextResponse.json(
        { error: "Local Ollama models must be run through the desktop app bridge (localHandshake)." },
        { status: 400 }
      );
    }
    return NextResponse.json({
      local: true,
      conversationId,
      model: modelDef.id,
      ollamaTag: modelDef.ollamaTag ?? modelDef.id.replace(/^ollama:/, ""),
      systemPrompt,
      maxTokens,
      temperature: temperature ?? null,
      autoSelected: autoSwitched,
      requestedModel: autoSwitched ? requestedModelId : undefined,
      autoNote: autoNote || undefined
    });
  }

  // 6b. Fit the history inside the model's real context window. Relayed models
  // hit keyless endpoints with as little as a 32k-token window, so a long build
  // session would otherwise 400 with "maximum context length exceeded".
  const contextBudgetChars = (
    model: ModelDef,
    system: string,
    maxTok: number,
    scale = 1
  ): number => {
    const relayed = model.provider === "free" || isRelayed(model);
    const window = model.contextWindow ?? 32000;
    const effective = relayed ? Math.min(window, 32000) : window;
    // Reserve room for the system prompt, the reply, and estimation slop.
    const reserve = maxTok + Math.ceil((system.length + 2000) / 3.5) + 1200;
    const tokenBudget = Math.max(2000, (effective - reserve) * scale);
    return Math.floor(tokenBudget * 3.5);
  };
  const fitHistory = (
    list: IncomingMessage[],
    model: ModelDef,
    scale = 1
  ): IncomingMessage[] =>
    fitMessagesToBudget(list, contextBudgetChars(model, systemPrompt, maxTokens, scale));

  const isContextError = (msg: string): boolean =>
    /maximum context length|context_length_exceeded|context window|prompt is too long|too many tokens|input is too long|exceeds (?:the )?(?:maximum|limit|context)|reduce the length of the (?:input )?prompt/i.test(
      msg
    );

  const fittedMessages = fitHistory(messages, modelDef);

  // Most recent assistant reply before this turn — used for duplicate-response
  // detection so the free Nemotron relay cannot loop on the same answer.
  const lastUserIdx = (() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") return i;
    return messages.length - 1;
  })();
  let previousAssistant = "";
  for (let i = lastUserIdx - 1; i >= 0; i--) {
    if (messages[i].role === "assistant" && messages[i].content.trim()) {
      previousAssistant = messages[i].content;
      break;
    }
  }
  if (previousAssistant) {
    systemPrompt += `\n\n## Conversation continuity rules\n- Answer the LATEST user message. Never repeat a previous assistant reply verbatim or near-verbatim.\n- Greetings ("yo", "wsp", "hey") get a short natural greeting back — not a task report.\n- "verify it" checks the most recent task/action using real tool results and reports what actually succeeded or failed.\n- "continue" resumes the unfinished task if one exists.\n`;
  }

  // 7. Stream provider response via SSE to client and persist on completion
  const encoder = new TextEncoder();
  const resolvedConversationId = conversationId;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {
          // client disconnected — ignore further writes
        }
      };

      send({
        type: "meta",
        conversationId: resolvedConversationId,
        model: modelDef.id,
        ...(autoSwitched
          ? { switched: true, autoSelected: true, requestedModel: requestedModelId, autoNote: autoNote || undefined }
          : {})
      });
      if (autoSwitched) {
        send({ type: "status", message: `${autoNote} (FREE MODE / automatic free selection).` });
      }

      let assistantText = "";
      let reasoningStartedAt = 0;
      // Greeting fast path: pure greetings never need a model turn (free relays
      // otherwise invent tasks or repeat old answers). Persist + answer locally.
      const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");
      const greetingOnly =
        lastUserMsg &&
        !lastUserMsg.images?.length &&
        detectConversationIntent(lastUserMsg.content) === "greeting";
      if (greetingOnly) {
        const raw = lastUserMsg!.content.trim().toLowerCase();
        const reply = /^(?:wsp|sup|wass?up|what'?s\s+up)$/.test(raw)
          ? "Not much! What are you working on?"
          : "Hey! What's up?";
        send({ type: "text", text: reply });
        try {
          await supabase.from("messages").insert({
            conversation_id: resolvedConversationId,
            user_id: user.id,
            role: "assistant",
            content: reply,
            model_id: modelDef.id,
            provider: modelDef.provider,
            tokens_used: null,
            attachments: [{ type: "meta", turnMs: Date.now() - requestStartedAt }]
          });
        } catch {
          // persistence failure must not break the reply
        }
        send({ type: "done", failed: false, model: modelDef.id });
        try {
          controller.close();
        } catch {
          // already closed
        }
        return;
      }
      let usage: { promptTokens?: number; completionTokens?: number } | undefined;
      let failed = false;

      // When a model runs out of output budget (finish_reason "length") or fails
      // before writing anything, switch to the next best available model and let
      // it pick up exactly where the previous one stopped. Up to 4 hand-offs.
      const MAX_CONTINUATIONS = autoContinue ? 4 : 0;
      // Never let a fallback (or hand-off) leave the free tier: a free model or
      // a FREE MODE session must not silently land on paid API credits.
      const fallbacks = fallbackModels(modelDef.id, {
        freeOnly: freeMode || !isBlockedInFreeMode(modelDef)
      }).slice(0, 4);
      let activeModel = modelDef;
      let fallbackIdx = 0;
      let convoMessages = fittedMessages;
      let contextRetry = 0;
      const CONTINUE_PROMPT =
        "Your previous reply was cut off by the output length limit. Continue exactly where you stopped — do not repeat anything already written, and if you were inside a code block, continue the code seamlessly.";

      // Limited regeneration if the model repeats its previous answer. A
      // repeat is detected while streaming; the stream is aborted, the client
      // is told to clear the partial text, and the same model retries with an
      // anti-repetition instruction (at most 2 retries).
      const MAX_REPEAT_RETRIES = 2;
      let repeatRetries = 0;
      let repeatedOut = false;
      try {
        outer: for (let repeatTry = 0; repeatTry <= MAX_REPEAT_RETRIES; repeatTry++) {
          if (repeatTry > 0) {
            assistantText = "";
            reasoningStartedAt = 0;
            usage = undefined;
            send({ type: "reset-text" });
            send({ type: "reasoning-reset" });
            activeModel = modelDef;
            fallbackIdx = 0;
            contextRetry = 0;
            convoMessages = fitHistory(messages, activeModel);
          }
          let lastCheckedLen = 0;
          let repeatedThisPass = false;
          for (let attempt = 0; attempt <= MAX_CONTINUATIONS; attempt++) {
            let truncated = false;
            let errored = "";
            const upstream = new AbortController();
            const onReqAbort = () => upstream.abort();
            if (request.signal.aborted) upstream.abort();
            else request.signal.addEventListener("abort", onReqAbort, { once: true });
            try {
              for await (const chunk of streamModel({
                model: activeModel.id,
                messages: convoMessages,
                system: systemPrompt,
                temperature,
                maxTokens,
                signal: upstream.signal
              })) {
                if (chunk.type === "text") {
                  assistantText += chunk.text;
                  send({ type: "text", text: chunk.text });
                  if (
                    !repeatedThisPass &&
                    previousAssistant &&
                    assistantText.length >= 60 &&
                    assistantText.length >= lastCheckedLen + 60
                  ) {
                    lastCheckedLen = assistantText.length;
                    if (isSubstantiallySimilar(assistantText, previousAssistant)) {
                      repeatedThisPass = true;
                      upstream.abort();
                      break;
                    }
                  }
                } else if (chunk.type === "reasoning") {
                  // Private reasoning is never forwarded to the client as text.
                  // Only signal that the model is thinking (for the timer).
                  if (!reasoningStartedAt) reasoningStartedAt = Date.now();
                  send({ type: "reasoning" });
                } else if (chunk.type === "done") {
                  usage = chunk.usage;
                  truncated = chunk.finishReason === "length";
                } else if (chunk.type === "error") {
                  errored = chunk.message;
                }
              }
            } catch (streamErr) {
              if (!repeatedThisPass && !request.signal.aborted) {
                errored = streamErr instanceof Error ? streamErr.message : "Stream failed";
              }
            } finally {
              request.signal.removeEventListener("abort", onReqAbort);
            }
            if (repeatedThisPass) break;
            if (request.signal.aborted) break outer;

            // Nothing written yet and the model errored → if it's a context-length
            // rejection, shrink the history and retry the same model before failing
            // over. Otherwise try the next best model from the start.
            if (errored && assistantText.length === 0) {
              if (isContextError(errored) && contextRetry < 2) {
                contextRetry += 1;
                const scale = contextRetry === 1 ? 0.55 : 0.3;
                convoMessages = fitHistory(messages, activeModel, scale);
                send({
                  type: "status",
                  message: "Conversation was too long for this model — trimmed older history and retrying…"
                });
                attempt--; // retry doesn't burn a continuation round
                continue;
              }
              const next = fallbacks[fallbackIdx++];
              if (next) {
                activeModel = next;
                contextRetry = 0;
                // A failed model's partial thinking isn't relevant to its replacement.
                if (reasoningStartedAt) {
                  reasoningStartedAt = 0;
                  send({ type: "reasoning-reset" });
                }
                send({
                  type: "status",
                  message: `${modelDef.name} failed — switching to ${next.name}…`
                });
                send({ type: "meta", conversationId: resolvedConversationId, model: next.id, switched: true });
                convoMessages = fitHistory(messages, next);
                attempt--; // a model failure doesn't burn a continuation round
                continue;
              }
              failed = true;
              send({ type: "error", message: errored });
              break outer;
            }

            if (!truncated || assistantText.length === 0) break;

            // Cut off by the token cap → switch to the next best model to finish.
            const next = fallbacks[fallbackIdx++];
            if (next) {
              activeModel = next;
              send({
                type: "status",
                message: `Token limit reached — switching to ${next.name} to continue…`
              });
              send({ type: "meta", conversationId: resolvedConversationId, model: next.id, switched: true });
            } else {
              send({ type: "status", message: "Reply was cut off — continuing automatically…" });
            }
            convoMessages = fitHistory(
              [
                ...messages,
                { role: "assistant", content: assistantText },
                { role: "user", content: CONTINUE_PROMPT }
              ],
              activeModel
            );
          }

          if (!repeatedThisPass) break;
          if (repeatRetries >= MAX_REPEAT_RETRIES) {
            repeatedOut = true;
            break;
          }
          repeatRetries++;
          send({ type: "status", message: "Repeating the previous answer — regenerating…" });
          systemPrompt += `

REGENERATE: Your last draft repeated the previous assistant reply almost word for word. Write a fresh answer to the latest user message only — do not reuse the previous answer.`;
        }
      } catch (err) {
        failed = true;
        const message = err instanceof Error ? err.message : "Stream failed";
        send({ type: "error", message });
      }

      // Persist whatever we got (if there's content)
      if (assistantText.length > 0) {
        const tokens = usage?.completionTokens ?? null;
        const turnMs = Date.now() - requestStartedAt;
        // Only the duration is persisted — never the raw private reasoning text.
        const metaAtt = {
          type: "meta" as const,
          turnMs,
          reasoningMs: reasoningStartedAt ? Math.max(0, Date.now() - reasoningStartedAt) : undefined
        };
        const attachments = [metaAtt];
        await supabase.from("messages").insert({
          conversation_id: resolvedConversationId,
          user_id: user.id,
          role: "assistant",
          content: assistantText,
          model_id: activeModel.id,
          provider: activeModel.provider,
          tokens_used: tokens,
          attachments
        });
        await supabase
          .from("conversations")
          .update({ model_id: activeModel.id, provider: activeModel.provider, updated_at: new Date().toISOString() })
          .eq("id", resolvedConversationId)
          .eq("user_id", user.id);
      }

      send({ type: "done", failed, usage, model: activeModel.id });
      try {
        controller.close();
      } catch {
        // already closed
      }
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    }
  });
}
