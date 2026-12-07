import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { Models } from "@opencode-ai/models";

const require = createRequire(import.meta.url);

const BUILTIN_ONLY_PROVIDERS = new Set(["gigachat", "giga4-opd"]);
const VALID_MODALITIES = new Set(["text", "audio", "image", "video", "pdf"]);
const VALID_STATUSES = new Set(["alpha", "beta", "deprecated"]);
const KNOWN_EFFORTS = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);

const ANTHROPIC_EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);
const OPENAI_EFFORTS = new Set(["none", "minimal", "low", "medium", "high", "xhigh"]);
const GOOGLE_EFFORTS = new Set(["minimal", "low", "medium", "high"]);
const GROQ_EFFORTS = new Set(["none", "low", "medium", "high"]);
const MISTRAL_EFFORTS = new Set(["none", "high"]);
const XAI_EFFORTS = new Set(["low", "medium", "high"]);
const XAI_CHAT_EFFORTS = new Set(["low", "high"]);
const VENICE_EFFORTS = new Set(["low", "medium", "high"]);

const FETCH_TIMEOUT_MS = 10_000;
const SIDECAR_NODE_CHUNK_RE = /\/out\/main\/chunks\/node-[^/]+\.js(?:$|\?)/i;

function readPackageVersion() {
  try {
    const entryPath = require.resolve("@opencode-ai/models");
    let dir = path.dirname(entryPath);
    for (let i = 0; i < 4; i++) {
      const candidate = path.join(dir, "package.json");
      if (fs.existsSync(candidate)) {
        const pkg = JSON.parse(fs.readFileSync(candidate, "utf8"));
        if (pkg?.name === "@opencode-ai/models" && typeof pkg?.version === "string") {
          return pkg.version;
        }
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeCost(raw) {
  if (!isPlainObject(raw)) return undefined;
  if (!Number.isFinite(raw.input) || !Number.isFinite(raw.output)) return undefined;
  const out = {
    input: raw.input,
    output: raw.output
  };
  if (Number.isFinite(raw.cache_read)) out.cache_read = raw.cache_read;
  if (Number.isFinite(raw.cache_write)) out.cache_write = raw.cache_write;
  if (isPlainObject(raw.context_over_200k) && Number.isFinite(raw.context_over_200k.input) && Number.isFinite(raw.context_over_200k.output)) {
    const over = {
      input: raw.context_over_200k.input,
      output: raw.context_over_200k.output
    };
    if (Number.isFinite(raw.context_over_200k.cache_read)) over.cache_read = raw.context_over_200k.cache_read;
    if (Number.isFinite(raw.context_over_200k.cache_write)) over.cache_write = raw.context_over_200k.cache_write;
    out.context_over_200k = over;
  }
  return out;
}

function sanitizeModel(modelId, raw) {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.name !== "string" || typeof raw.release_date !== "string") return null;
  if (typeof raw.attachment !== "boolean" || typeof raw.reasoning !== "boolean" || typeof raw.tool_call !== "boolean") {
    return null;
  }
  if (!isPlainObject(raw.limit) || !Number.isFinite(raw.limit.context) || !Number.isFinite(raw.limit.output)) {
    return null;
  }

  const out = {
    id: typeof raw.id === "string" && raw.id ? raw.id : modelId,
    name: raw.name,
    release_date: raw.release_date,
    attachment: raw.attachment,
    reasoning: raw.reasoning,
    tool_call: raw.tool_call,
    limit: {
      context: raw.limit.context,
      output: raw.limit.output,
      ...(Number.isFinite(raw.limit.input) ? { input: raw.limit.input } : {})
    }
  };

  if (typeof raw.family === "string") out.family = raw.family;
  if (typeof raw.temperature === "boolean") out.temperature = raw.temperature;

  if (raw.interleaved === true) {
    out.interleaved = true;
  } else if (
    isPlainObject(raw.interleaved) &&
    (raw.interleaved.field === "reasoning_content" || raw.interleaved.field === "reasoning_details")
  ) {
    out.interleaved = { field: raw.interleaved.field };
  }

  const cost = sanitizeCost(raw.cost);
  if (cost) out.cost = cost;

  if (isPlainObject(raw.modalities) && Array.isArray(raw.modalities.input) && Array.isArray(raw.modalities.output)) {
    out.modalities = {
      input: raw.modalities.input.filter((m) => typeof m === "string" && VALID_MODALITIES.has(m)),
      output: raw.modalities.output.filter((m) => typeof m === "string" && VALID_MODALITIES.has(m))
    };
  }

  if (isPlainObject(raw.experimental) && isPlainObject(raw.experimental.modes)) {
    const modes = {};
    for (const [modeKey, modeVal] of Object.entries(raw.experimental.modes)) {
      if (!isPlainObject(modeVal)) continue;
      const sanitizedMode = {};
      const modeCost = sanitizeCost(modeVal.cost);
      if (modeCost) sanitizedMode.cost = modeCost;
      if (isPlainObject(modeVal.provider)) {
        const prov = {};
        if (isPlainObject(modeVal.provider.body)) prov.body = modeVal.provider.body;
        if (isPlainObject(modeVal.provider.headers)) {
          const headers = {};
          for (const [hk, hv] of Object.entries(modeVal.provider.headers)) {
            if (typeof hv === "string") headers[hk] = hv;
          }
          prov.headers = headers;
        }
        if (Object.keys(prov).length > 0) sanitizedMode.provider = prov;
      }
      modes[modeKey] = sanitizedMode;
    }
    if (Object.keys(modes).length > 0) {
      out.experimental = { modes };
    }
  }

  if (typeof raw.status === "string" && VALID_STATUSES.has(raw.status)) {
    out.status = raw.status;
  }

  if (isPlainObject(raw.provider)) {
    const prov = {};
    if (typeof raw.provider.npm === "string") prov.npm = raw.provider.npm;
    if (typeof raw.provider.api === "string") prov.api = raw.provider.api;
    if (Object.keys(prov).length > 0) out.provider = prov;
  }

  if (Array.isArray(raw.reasoning_options) && raw.reasoning_options.length > 0) {
    out.reasoning_options = raw.reasoning_options;
  }

  return out;
}

/**
 * Sanitizes a raw Models.dev ProviderMap so it passes MultiTool's Effect Schema
 * cleanly while never injecting built-in-only MultiTool providers (gigachat, giga4-opd).
 */
export function sanitizeProviderCatalog(rawCatalog) {
  if (!isPlainObject(rawCatalog)) return {};
  const result = {};
  for (const [providerId, rawProvider] of Object.entries(rawCatalog)) {
    if (BUILTIN_ONLY_PROVIDERS.has(providerId)) continue;
    if (!isPlainObject(rawProvider) || typeof rawProvider.name !== "string" || !isPlainObject(rawProvider.models)) {
      continue;
    }
    const env = Array.isArray(rawProvider.env)
      ? rawProvider.env.filter((item) => typeof item === "string")
      : [];
    const models = {};
    for (const [modelId, rawModel] of Object.entries(rawProvider.models)) {
      const sanitized = sanitizeModel(modelId, rawModel);
      if (sanitized) models[modelId] = sanitized;
    }
    if (Object.keys(models).length === 0) continue;

    const provider = {
      id: typeof rawProvider.id === "string" && rawProvider.id ? rawProvider.id : providerId,
      name: rawProvider.name,
      env,
      models
    };
    if (typeof rawProvider.api === "string") provider.api = rawProvider.api;
    if (typeof rawProvider.npm === "string") provider.npm = rawProvider.npm;
    result[providerId] = provider;
  }
  return result;
}

export function extractReasoningOptionsIndex(rawCatalog) {
  const index = new Map();
  if (!isPlainObject(rawCatalog)) return index;
  for (const [providerId, provider] of Object.entries(rawCatalog)) {
    if (BUILTIN_ONLY_PROVIDERS.has(providerId)) continue;
    if (!isPlainObject(provider?.models)) continue;
    for (const [modelId, model] of Object.entries(provider.models)) {
      if (Array.isArray(model?.reasoning_options) && model.reasoning_options.length > 0) {
        index.set(`${providerId}/${modelId}`, model.reasoning_options);
      }
    }
  }
  return index;
}

function uniqueValidEfforts(values, allowedSet) {
  const seen = new Set();
  const out = [];
  for (const value of values) {
    if (typeof value !== "string" || !KNOWN_EFFORTS.has(value)) continue;
    if (allowedSet && !allowedSet.has(value)) continue;
    if (seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

/**
 * Converts Models.dev `reasoning_options` into provider-specific MultiTool/AI-SDK
 * variant option maps. Returns `undefined` when stock `variants2()` should handle
 * the model (e.g. built-in models, unknown models, or budget-only models).
 */
export function buildVariantsFromReasoningOptions(model, reasoningOptions) {
  if (!model?.capabilities?.reasoning) return {};
  if (!Array.isArray(reasoningOptions) || reasoningOptions.length === 0) return undefined;

  const effortOpt = reasoningOptions.find((opt) => opt?.type === "effort" && Array.isArray(opt.values));
  const budgetOpt = reasoningOptions.find((opt) => opt?.type === "budget_tokens");
  const toggleOpt = reasoningOptions.find((opt) => opt?.type === "toggle");

  // Toggle-only models (no effort levels and no token budget) do not expose effort variants.
  if (!effortOpt && !budgetOpt && toggleOpt) {
    return {};
  }

  // Budget-only models fall back to stock budget_tokens handling (e.g. Gemini 2.5, Claude 4.5 Haiku).
  if (!effortOpt) {
    return undefined;
  }

  const npm = model.api?.npm || "@ai-sdk/openai-compatible";
  const modelId = String(model.id || "");
  const apiId = String(model.api?.id || modelId);
  const idLower = modelId.toLowerCase();
  const apiLower = apiId.toLowerCase();
  const providerId = String(model.providerID || "");

  switch (npm) {
    case "@openrouter/ai-sdk-provider": {
      const efforts = uniqueValidEfforts(effortOpt.values, KNOWN_EFFORTS);
      if (efforts.length === 0) return {};
      return Object.fromEntries(efforts.map((effort) => [effort, { reasoning: { effort } }]));
    }

    case "@ai-sdk/anthropic":
    case "@ai-sdk/google-vertex/anthropic": {
      let efforts = uniqueValidEfforts(effortOpt.values, ANTHROPIC_EFFORTS);
      if (providerId === "github-copilot") {
        if (apiLower.includes("opus-4.7")) efforts = ["medium"];
        efforts = efforts.filter((v) => v !== "max" && v !== "xhigh");
      }
      if (efforts.length === 0) return undefined;
      const isOpus47 = apiLower.includes("opus-4-7") || apiLower.includes("opus-4.7");
      const useBudgetedThinking = Boolean(budgetOpt) && !efforts.includes("max") && !efforts.includes("xhigh");
      const budgetTokens = Math.min(16_000, Math.max(1024, Math.floor((model.limit?.output || 32_000) / 2 - 1)));
      return Object.fromEntries(
        efforts.map((effort) => [
          effort,
          useBudgetedThinking
            ? {
                thinking: { type: "enabled", budgetTokens },
                effort
              }
            : {
                thinking: {
                  type: "adaptive",
                  ...(isOpus47 ? { display: "summarized" } : {})
                },
                effort
              }
        ])
      );
    }

    case "@ai-sdk/amazon-bedrock": {
      const efforts = uniqueValidEfforts(effortOpt.values, ANTHROPIC_EFFORTS);
      if (efforts.length === 0) return undefined;
      const isAnthropic = apiLower.includes("anthropic");
      const isOpus47 = apiLower.includes("opus-4-7") || apiLower.includes("opus-4.7");
      const isAdaptive = isAnthropic && !budgetOpt;
      return Object.fromEntries(
        efforts.map((effort) => [
          effort,
          {
            reasoningConfig: {
              type: isAdaptive ? "adaptive" : "enabled",
              maxReasoningEffort: effort,
              ...(isAdaptive && isOpus47 ? { display: "summarized" } : {})
            }
          }
        ])
      );
    }

    case "@ai-sdk/google":
    case "@ai-sdk/google-vertex": {
      const efforts = uniqueValidEfforts(effortOpt.values, GOOGLE_EFFORTS);
      if (efforts.length === 0) return undefined;
      return Object.fromEntries(
        efforts.map((effort) => [
          effort,
          {
            thinkingConfig: {
              includeThoughts: true,
              thinkingLevel: effort
            }
          }
        ])
      );
    }

    case "@ai-sdk/openai":
    case "@ai-sdk/azure": {
      const efforts = uniqueValidEfforts(effortOpt.values, OPENAI_EFFORTS);
      if (efforts.length === 0) return {};
      return Object.fromEntries(
        efforts.map((effort) => [
          effort,
          {
            reasoningEffort: effort,
            reasoningSummary: "auto",
            include: ["reasoning.encrypted_content"]
          }
        ])
      );
    }

    case "@ai-sdk/github-copilot": {
      if (idLower.includes("gemini")) return {};
      const efforts = uniqueValidEfforts(effortOpt.values, OPENAI_EFFORTS);
      if (efforts.length === 0) return {};
      if (idLower.includes("claude")) {
        return Object.fromEntries(efforts.map((effort) => [effort, { reasoningEffort: effort }]));
      }
      return Object.fromEntries(
        efforts.map((effort) => [
          effort,
          {
            reasoningEffort: effort,
            reasoningSummary: "auto",
            include: ["reasoning.encrypted_content"]
          }
        ])
      );
    }

    case "@ai-sdk/gateway": {
      if (idLower.includes("anthropic")) {
        const efforts = uniqueValidEfforts(effortOpt.values, ANTHROPIC_EFFORTS);
        if (efforts.length === 0) return undefined;
        return Object.fromEntries(
          efforts.map((effort) => [effort, { thinking: { type: "adaptive" }, effort }])
        );
      }
      if (idLower.includes("google")) {
        const efforts = uniqueValidEfforts(effortOpt.values, GOOGLE_EFFORTS);
        if (efforts.length === 0) return undefined;
        return Object.fromEntries(
          efforts.map((effort) => [effort, { includeThoughts: true, thinkingLevel: effort }])
        );
      }
      const efforts = uniqueValidEfforts(effortOpt.values, KNOWN_EFFORTS);
      if (efforts.length === 0) return {};
      return Object.fromEntries(efforts.map((effort) => [effort, { reasoningEffort: effort }]));
    }

    case "@ai-sdk/xai": {
      const allowed = idLower.includes("grok-3-mini") ? XAI_CHAT_EFFORTS : XAI_EFFORTS;
      const efforts = uniqueValidEfforts(effortOpt.values, allowed);
      if (efforts.length === 0) return {};
      return Object.fromEntries(efforts.map((effort) => [effort, { reasoningEffort: effort }]));
    }

    case "@ai-sdk/groq": {
      const efforts = uniqueValidEfforts(effortOpt.values, GROQ_EFFORTS);
      if (efforts.length === 0) return {};
      return Object.fromEntries(efforts.map((effort) => [effort, { reasoningEffort: effort }]));
    }

    case "@ai-sdk/mistral": {
      const efforts = uniqueValidEfforts(effortOpt.values, MISTRAL_EFFORTS);
      if (efforts.length === 0) return {};
      return Object.fromEntries(efforts.map((effort) => [effort, { reasoningEffort: effort }]));
    }

    case "venice-ai-sdk-provider": {
      const efforts = uniqueValidEfforts(effortOpt.values, VENICE_EFFORTS);
      if (efforts.length === 0) return {};
      return Object.fromEntries(efforts.map((effort) => [effort, { reasoningEffort: effort }]));
    }

    case "@ai-sdk/cohere":
    case "@ai-sdk/perplexity":
      return {};

    case "@jerome-benoit/sap-ai-provider-v2": {
      if (apiLower.includes("anthropic")) {
        const efforts = uniqueValidEfforts(effortOpt.values, ANTHROPIC_EFFORTS);
        if (efforts.length === 0) return undefined;
        return Object.fromEntries(
          efforts.map((effort) => [effort, { thinking: { type: "adaptive" }, effort }])
        );
      }
      if (apiLower.includes("gpt") || /\bo[1-9]/.test(apiId)) {
        const efforts = uniqueValidEfforts(effortOpt.values, OPENAI_EFFORTS);
        if (efforts.length === 0) return {};
        return Object.fromEntries(efforts.map((effort) => [effort, { reasoningEffort: effort }]));
      }
      return undefined;
    }

    case "@ai-sdk/cerebras":
    case "@ai-sdk/togetherai":
    case "@ai-sdk/deepinfra":
    case "@ai-sdk/openai-compatible":
    default: {
      const efforts = uniqueValidEfforts(effortOpt.values, KNOWN_EFFORTS);
      if (efforts.length === 0) return {};
      const isZai = providerId.includes("zai") || providerId.includes("zhipuai");
      return Object.fromEntries(
        efforts.map((effort) => [
          effort,
          isZai && effort === "none"
            ? { reasoningEffort: "none", thinking: { type: "disabled" } }
            : { reasoningEffort: effort }
        ])
      );
    }
  }
}

/**
 * In-memory ESM patch for MultiTool's sidecar bundle (`out/main/chunks/node-*.js`):
 * 1. Replaces `ModelsDev.fetchApi` with `@opencode-ai/models`'s `Models.make().providers()`.
 * 2. Replaces `ModelsDev.loadSnapshot` with `@opencode-ai/models/snapshot` instead of the stale bundled snapshot.
 * 3. Intercepts `ModelsDev.loadFromDisk` so caches older than the package snapshot are skipped and valid caches
 *    have their `reasoning_options` indexed before Effect Schema decoding strips unknown fields.
 * 4. Wires `reasoning_options` into `variants2(model)` for third-party models while leaving built-in models
 *    (`gigachat`, `giga4-opd`, built-in brokered `deepseek`) strictly on MultiTool's built-in source.
 */
export function patchSidecarModelsCatalog(code) {
  if (!code.includes('"@opencode/ModelsDev"') || !code.includes("ModelsDev.fetchApi")) {
    return { applied: false, skipped: true, code, note: "Not sidecar ModelsDev bundle" };
  }

  let patched = code;
  const notes = [];

  const fetchApiRe =
    /const\s+fetchApi\s*=\s*([\w$]+)\.fn\("ModelsDev\.fetchApi"\)\(function\*\s*\(\)\s*\{\s*return\s+yield\*\s+[\w$]+\.get\(`\$\{([\w$]+)\}\/api\.json`\)\.pipe\([\w$]+\.setHeader\("User-Agent",\s*([\w$]+\.USER_AGENT)\),[\s\S]*?\.timeout\("10 seconds"\)\);\s*\}\);/;
  if (!fetchApiRe.test(patched)) {
    return { applied: false, code, note: "ModelsDev.fetchApi anchor not found" };
  }
  patched = patched.replace(
    fetchApiRe,
    `const fetchApi = $1.fn("ModelsDev.fetchApi")(function* () {\n` +
      `      return yield* $1.tryPromise({\n` +
      `        try: () => globalThis.__multitoolModModelsCatalog.fetchLiveText({ sourceUrl: $2, userAgent: $3 }),\n` +
      `        catch: (cause) => cause instanceof Error ? cause : new Error(String(cause))\n` +
      `      });\n` +
      `    });`
  );
  notes.push("ModelsDev.fetchApi");

  const loadSnapshotRe =
    /(const\s+loadSnapshot\s*=\s*[\w$]+\.tryPromise\(\{\s*try:\s*\(\)\s*=>\s*)Promise\.resolve\(\)\.then\(\(\)\s*=>\s*\(init_models_snapshot\(\),\s*exports_models_snapshot\)\)\.then\(\([\w$]+\)\s*=>\s*[\w$]+\.snapshot\)/;
  if (!loadSnapshotRe.test(patched)) {
    return { applied: false, code, note: "ModelsDev.loadSnapshot anchor not found" };
  }
  patched = patched.replace(loadSnapshotRe, `$1globalThis.__multitoolModModelsCatalog.getSnapshot()`);
  notes.push("ModelsDev.loadSnapshot");

  const loadFromDiskRe =
    /(const\s+loadFromDisk\s*=\s*([\w$]+)\.fnUntraced\(function\*\s*\(quarantineInvalid\)\s*\{\s*if\s*\(!\(yield\*\s*([\w$]+)\.existsSafe\(([\w$]+)\)\)\)\s*return\s*\{\s*invalid:\s*false\s*\};\s*)(const\s+[\w$]+\s*=\s*yield\*\s*\3\.readJson\(\4\)\.pipe\()(\2\.flatMap\(decodeCatalog\),)/;
  if (!loadFromDiskRe.test(patched)) {
    return { applied: false, code, note: "ModelsDev.loadFromDisk anchor not found" };
  }
  patched = patched.replace(
    loadFromDiskRe,
    `$1const __mtmSkipDisk = yield* $2.tryPromise({\n` +
      `        try: () => globalThis.__multitoolModModelsCatalog.shouldSkipDiskCache({ cachePath: $4, isCustomPath: Boolean(Flag.OPENCODE_MODELS_PATH) }),\n` +
      `        catch: () => false\n` +
      `      }).pipe($2.catch(() => $2.succeed(false)));\n` +
      `      if (__mtmSkipDisk)\n` +
      `        return { invalid: false };\n` +
      `      $5$2.map((__mtmRaw) => globalThis.__multitoolModModelsCatalog.prepareDiskCatalog(__mtmRaw, { cachePath: $4, isCustomPath: Boolean(Flag.OPENCODE_MODELS_PATH) })), $6`
  );
  notes.push("ModelsDev.loadFromDisk");

  const variantsRe =
    /(function\s+variants\d*\(model\)\s*\{\s*if\s*\(!model\.capabilities\.reasoning(?:\s*\|\|\s*model\.providerID\s*===\s*"giga4-opd")?\)\s*return\s*\{\};)/;
  if (!variantsRe.test(patched)) {
    return { applied: false, code, note: "variants2 anchor not found" };
  }
  patched = patched.replace(
    variantsRe,
    `$1\n` +
      `  const __mtmVariants = globalThis.__multitoolModModelsCatalog?.resolveVariants?.(model, {\n` +
      `    isBuiltinModel: model.providerID === "gigachat" || model.providerID === "giga4-opd" || (model.providerID === "deepseek" && Boolean(brokeredModel("deepseek", model.id)))\n` +
      `  });\n` +
      `  if (__mtmVariants !== void 0)\n` +
      `    return __mtmVariants;`
  );
  notes.push("variants2");

  return {
    applied: true,
    code: patched,
    note: `Replaced stock ModelsDev source with @opencode-ai/models (${notes.join(", ")})`
  };
}

export function createModelsCatalogBridge() {
  const packageVersion = readPackageVersion();
  let snapshotPromise = null;
  let snapshotCache = null; // { providers, generatedAt, generatedAtMs }
  let reasoningOptionsIndex = new Map();

  const status = {
    packageName: "@opencode-ai/models",
    packageVersion,
    snapshotGeneratedAt: null,
    activeSource: null,
    lastLoadedAt: null,
    lastLiveFetchAt: null,
    lastLiveFetchError: null,
    providerCount: 0,
    modelCount: 0,
    reasoningModelsIndexed: 0,
    sidecarPatchApplied: false,
    sidecarPatchNote: null
  };

  function recordCatalog(sanitizedProviders, sourceName) {
    reasoningOptionsIndex = extractReasoningOptionsIndex(sanitizedProviders);
    const providerEntries = Object.values(sanitizedProviders);
    let modelCount = 0;
    for (const provider of providerEntries) {
      modelCount += Object.keys(provider.models || {}).length;
    }
    status.activeSource = sourceName;
    status.lastLoadedAt = Date.now();
    status.providerCount = providerEntries.length;
    status.modelCount = modelCount;
    status.reasoningModelsIndexed = reasoningOptionsIndex.size;
  }

  async function loadSnapshotData() {
    if (snapshotCache) return snapshotCache;
    if (!snapshotPromise) {
      snapshotPromise = import("@opencode-ai/models/snapshot")
        .then((mod) => {
          const sanitized = sanitizeProviderCatalog(mod.providers);
          const generatedAt = typeof mod.generatedAt === "string" ? mod.generatedAt : null;
          const generatedAtMs = generatedAt ? Date.parse(generatedAt) : 0;
          snapshotCache = {
            providers: sanitized,
            generatedAt,
            generatedAtMs: Number.isFinite(generatedAtMs) ? generatedAtMs : 0
          };
          status.snapshotGeneratedAt = generatedAt;
          return snapshotCache;
        })
        .catch((err) => {
          snapshotPromise = null;
          throw err;
        });
    }
    return snapshotPromise;
  }

  async function getSnapshot() {
    const snap = await loadSnapshotData();
    recordCatalog(snap.providers, "@opencode-ai/models/snapshot");
    console.log(
      `[MultiToolMod] Loaded @opencode-ai/models@${packageVersion} snapshot (${snap.generatedAt || "unknown"}): ${status.providerCount} providers, ${status.modelCount} models (${status.reasoningModelsIndexed} with reasoning_options)`
    );
    return snap.providers;
  }

  async function shouldSkipDiskCache({ cachePath, isCustomPath = false } = {}) {
    if (isCustomPath || !cachePath) return false;
    try {
      const stat = fs.statSync(cachePath);
      const snap = await loadSnapshotData();
      if (snap.generatedAtMs > 0 && stat.mtimeMs < snap.generatedAtMs) {
        console.log(
          `[MultiToolMod] Skipping stale disk models cache (${new Date(stat.mtimeMs).toISOString()} < snapshot ${snap.generatedAt})`
        );
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  function prepareDiskCatalog(rawCatalog, { isCustomPath = false } = {}) {
    if (isCustomPath) {
      if (isPlainObject(rawCatalog)) {
        const idx = extractReasoningOptionsIndex(rawCatalog);
        if (idx.size > 0) {
          reasoningOptionsIndex = idx;
          status.reasoningModelsIndexed = idx.size;
        }
        status.activeSource = "custom-models-path";
        status.lastLoadedAt = Date.now();
      }
      return rawCatalog;
    }
    const sanitized = sanitizeProviderCatalog(rawCatalog);
    if (Object.keys(sanitized).length === 0) {
      return rawCatalog;
    }
    recordCatalog(sanitized, "disk-cache");
    console.log(
      `[MultiToolMod] Loaded disk models cache via @opencode-ai/models bridge: ${status.providerCount} providers, ${status.modelCount} models (${status.reasoningModelsIndexed} with reasoning_options)`
    );
    return sanitized;
  }

  async function fetchLiveText({ sourceUrl = "https://models.dev", userAgent } = {}) {
    try {
      const client = Models.make({
        baseUrl: sourceUrl,
        ...(userAgent ? { headers: { "User-Agent": userAgent } } : {})
      });
      const liveProviders = await client.providers({
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
      const sanitized = sanitizeProviderCatalog(liveProviders);
      if (Object.keys(sanitized).length === 0) {
        throw new Error("@opencode-ai/models returned an empty provider catalog");
      }
      recordCatalog(sanitized, `@opencode-ai/models (${sourceUrl})`);
      status.lastLiveFetchAt = Date.now();
      status.lastLiveFetchError = null;
      console.log(
        `[MultiToolMod] Refreshed models catalog via @opencode-ai/models@${packageVersion}: ${status.providerCount} providers, ${status.modelCount} models (${status.reasoningModelsIndexed} with reasoning_options)`
      );
      return JSON.stringify(sanitized);
    } catch (err) {
      status.lastLiveFetchError = err instanceof Error ? err.message : String(err);
      throw err;
    }
  }

  function lookupReasoningOptions(model) {
    if (!model || !reasoningOptionsIndex.size) return undefined;
    const providerId = String(model.providerID || "");
    const modelId = String(model.id || "");
    const apiId = String(model.api?.id || "");

    const keys = [
      `${providerId}/${modelId}`,
      ...(apiId && apiId !== modelId ? [`${providerId}/${apiId}`] : []),
      ...(providerId === "deepseek-personal"
        ? [`deepseek/${modelId}`, ...(apiId && apiId !== modelId ? [`deepseek/${apiId}`] : [])]
        : [])
    ];
    for (const key of keys) {
      const found = reasoningOptionsIndex.get(key);
      if (found) return found;
    }
    return undefined;
  }

  function resolveVariants(model, { isBuiltinModel = false } = {}) {
    // Keep built-in MultiTool models strictly on MultiTool's built-in source.
    if (isBuiltinModel) return undefined;
    const reasoningOptions = lookupReasoningOptions(model);
    if (!reasoningOptions) return undefined;
    return buildVariantsFromReasoningOptions(model, reasoningOptions);
  }

  function setPatchResult(applied, note) {
    status.sidecarPatchApplied = Boolean(applied);
    status.sidecarPatchNote = note || null;
  }

  function getStatus() {
    return { ...status };
  }

  return {
    getSnapshot,
    shouldSkipDiskCache,
    prepareDiskCatalog,
    fetchLiveText,
    resolveVariants,
    setPatchResult,
    getStatus
  };
}

export function createModelsCatalogPlugin() {
  return {
    id: "models-catalog",
    name: "Models.dev Catalog (@opencode-ai/models)",
    version: "0.1.0",
    description:
      "Replaces MultiTool's stock third-party ModelsDev catalog source with @opencode-ai/models (live client + fresh snapshot + reasoning_options), keeping built-in models on MultiTool's built-in source.",

    setup({ ipc }) {
      const bridge = createModelsCatalogBridge();
      globalThis.__multitoolModModelsCatalog = bridge;

      if (typeof registerHooks === "function") {
        registerHooks({
          load(url, context, nextLoad) {
            const loaded = nextLoad(url, context);
            if (!SIDECAR_NODE_CHUNK_RE.test(url) || !loaded || loaded.source == null) {
              return loaded;
            }
            const sourceText =
              typeof loaded.source === "string"
                ? loaded.source
                : loaded.source instanceof Uint8Array
                  ? Buffer.from(loaded.source).toString("utf8")
                  : null;
            if (!sourceText) return loaded;

            try {
              const res = patchSidecarModelsCatalog(sourceText);
              if (!res.skipped) {
                bridge.setPatchResult(res.applied, res.note);
                if (res.applied) {
                  console.log(`[MultiToolMod] Patched sidecar bundle (${path.basename(url)}): ${res.note}`);
                  return { ...loaded, source: res.code };
                }
                console.warn(`[MultiToolMod] Failed to patch sidecar ModelsDev (${path.basename(url)}): ${res.note}`);
              }
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              bridge.setPatchResult(false, msg);
              console.error("[MultiToolMod] Sidecar ModelsDev patch threw:", err);
            }
            return loaded;
          }
        });
      } else {
        bridge.setPatchResult(false, "node:module registerHooks is not available in this runtime");
        console.warn("[MultiToolMod] registerHooks unavailable; @opencode-ai/models sidecar hook skipped");
      }

      ipc.handleMod("mod:models-catalog:status", () => bridge.getStatus());
    }
  };
}
