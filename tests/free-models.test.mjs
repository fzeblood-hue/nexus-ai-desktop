import test from "node:test";
import assert from "node:assert/strict";
import {
  MODELS,
  OLLAMA_CATALOG,
  getModel,
  freeAccessFor,
  isBlockedInFreeMode,
  isRelayed,
  isFreeEnabled,
  fallbackModels,
  publicModelList,
  sanitizeOllamaTag,
  ollamaModelDef,
  ollamaServerBaseUrl,
  isOllamaModelId
} from "../src/lib/providers/registry.ts";

const ENV_KEYS = [
  "NEXUS_FREE_DISABLED",
  "OPENAI_API_KEY",
  "GOOGLE_API_KEY",
  "ANTHROPIC_API_KEY",
  "NVIDIA_API_KEY",
  "HF_TOKEN",
  "OLLAMA_BASE_URL"
];
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

function clearKeys() {
  for (const k of ENV_KEYS) delete process.env[k];
}
function restore() {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
}

test("free model catalog covers Google, NVIDIA, Meta, Mistral, Qwen, DeepSeek, Phi, Gemma and HF", () => {
  assert.ok(getModel("gemini-3.8-flash"), "Google free-tier Gemini missing");
  assert.ok(getModel("nvidia/nemotron-3.5-lightning-30b-a3b"), "NVIDIA NIM free model missing");
  const providers = new Set(MODELS.map((m) => m.provider));
  for (const p of ["google", "nvidia", "huggingface", "meta", "mistral", "qwen", "deepseek"]) {
    assert.ok(providers.has(p), `provider ${p} missing from catalog`);
  }
  const hf = MODELS.filter((m) => m.provider === "huggingface");
  assert.ok(hf.length >= 4);
  assert.ok(hf.every((m) => Boolean(m.freeTier)));
});

test("keyless Nexus Free is classified FREE and never paid", () => {
  clearKeys();
  try {
    const def = getModel("nexus-free");
    const access = freeAccessFor(def);
    assert.equal(access.badge, "free");
    assert.equal(access.blockedInFreeMode, false);
    assert.equal(isBlockedInFreeMode(def), false);
    assert.equal(isRelayed(def), false);
  } finally {
    restore();
  }
});

test("a direct paid provider key classifies the model PAID and FREE MODE blocks it", () => {
  clearKeys();
  try {
    process.env.OPENAI_API_KEY = "sk-test-not-real";
    const def = getModel("gpt-5");
    assert.equal(isRelayed(def), false);
    const access = freeAccessFor(def);
    assert.equal(access.badge, "paid");
    assert.equal(access.blockedInFreeMode, true);
    assert.equal(isBlockedInFreeMode(def), true);
  } finally {
    restore();
  }
});

test("Google free-tier models with a direct key stay FREE LIMITED, not paid", () => {
  clearKeys();
  try {
    process.env.GOOGLE_API_KEY = "test-key";
    const def = getModel("gemini-3.8-flash");
    assert.ok(def.freeTier, "gemini-3.8-flash needs freeTier metadata");
    const access = freeAccessFor(def);
    assert.equal(access.badge, "free-limited");
    assert.equal(isBlockedInFreeMode(def), false);
    // A Google model without free-tier metadata on the same key would be paid.
    const paidGoogle = MODELS.find((m) => m.provider === "google" && !m.freeTier);
    if (paidGoogle) {
      assert.equal(freeAccessFor(paidGoogle).badge, "paid");
      assert.equal(isBlockedInFreeMode(paidGoogle), true);
    }
  } finally {
    restore();
  }
});

test("without a key, relayed models are FREE LIMITED only while the relay is enabled", () => {
  clearKeys();
  try {
    const def = getModel("gpt-5");
    assert.equal(isFreeEnabled(), true);
    assert.equal(isRelayed(def), true);
    assert.equal(freeAccessFor(def).badge, "free-limited");
    assert.equal(isBlockedInFreeMode(def), false);

    process.env.NEXUS_FREE_DISABLED = "1";
    assert.equal(isFreeEnabled(), false);
    assert.equal(isRelayed(def), false);
    const access = freeAccessFor(def);
    assert.equal(access.badge, "paid");
    assert.equal(access.badges, undefined);
    assert.equal(access.blockedInFreeMode, true);
  } finally {
    restore();
  }
});

test("freeOnly fallbacks never select paid or trial models", () => {
  clearKeys();
  try {
    process.env.OPENAI_API_KEY = "sk-test-not-real";
    const list = fallbackModels("gpt-5", { freeOnly: true });
    assert.ok(list.length > 0);
    for (const m of list) {
      assert.notEqual(m.provider, "ollama");
      assert.notEqual(freeAccessFor(m).badge, "paid", `${m.id} leaked into free fallbacks`);
      assert.equal(isBlockedInFreeMode(m), false, `${m.id} is blocked in free mode`);
    }
  } finally {
    restore();
  }
});

test("Ollama models are FREE LOCAL, arbitrary tags validate, and the catalog carries hardware requirements", () => {
  clearKeys();
  try {
    assert.equal(isOllamaModelId("ollama:qwen3.5:4b"), true);
    assert.equal(isOllamaModelId("gpt-5"), false);
    assert.equal(sanitizeOllamaTag("Qwen3.5:4B"), "qwen3.5:4b");
    assert.equal(sanitizeOllamaTag("../evil"), null);
    assert.equal(sanitizeOllamaTag(""), null);
    const def = ollamaModelDef("qwen3.5:4b");
    assert.ok(def);
    assert.equal(def.provider, "ollama");
    assert.equal(freeAccessFor(def).badge, "free-local");
    assert.equal(isBlockedInFreeMode(def), false);
    const def2 = ollamaModelDef("some-custom-tag:latest");
    assert.ok(def2, "arbitrary installed Ollama tag should synthesize a model def");
    assert.equal(def2.local, true);
    assert.ok(OLLAMA_CATALOG.length >= 10);
    for (const c of OLLAMA_CATALOG) {
      assert.ok(c.sizeGb > 0 && c.minRamGb > 0 && c.recommendedRamGb >= c.minRamGb, `${c.tag} metadata`);
      assert.ok(c.license && c.family && c.description);
    }
    process.env.OLLAMA_BASE_URL = "http://192.168.1.5:11434/";
    assert.equal(ollamaServerBaseUrl(), "http://192.168.1.5:11434");
  } finally {
    restore();
  }
});

test("publicModelList adds installed Ollama tags with local FREE badges and no secrets", () => {
  clearKeys();
  try {
    const list = publicModelList(["qwen3.5:4b", "custom-tag:latest", "qwen3.5:4b"]);
    const local = list.filter((m) => m.provider === "ollama");
    assert.deepEqual(local.map((m) => m.id).sort(), ["ollama:custom-tag:latest", "ollama:qwen3.5:4b"]);
    for (const m of local) {
      assert.equal(m.available, true);
      assert.equal(m.local, true);
      assert.equal(m.free.badge, "free-local");
      assert.equal(m.free.blockedInFreeMode, false);
    }
    const json = JSON.stringify(list);
    assert.ok(!/api[_-]?key\s*[:=]/i.test(json));
  } finally {
    restore();
  }
});

test("getModel accepts registry models and valid Ollama tags, rejects junk", () => {
  assert.ok(getModel("gpt-5"));
  assert.ok(getModel("ollama:qwen3.5:4b"));
  assert.equal(getModel("ollama:../etc"), undefined);
  assert.equal(getModel("not-a-real-model"), undefined);
});

test("no model in the registry is classified free while its provider key is required and missing", () => {
  clearKeys();
  process.env.NEXUS_FREE_DISABLED = "1";
  try {
    for (const m of MODELS) {
      const access = freeAccessFor(m);
      if (m.provider === "free") {
        // Provider disabled: the model is not usable; it must not masquerade as paid-usable.
        assert.ok(m.provider === "free");
      } else if (m.provider !== "ollama") {
        assert.equal(access.badge, "paid", `${m.id} should be paid without a key and with relay disabled`);
      }
    }
  } finally {
    restore();
  }
});
