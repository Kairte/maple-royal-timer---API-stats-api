import { Router } from "express";
import { createNexonOpenIdRouter } from "./nexon-open-id.js";

export const mapleRouter = Router();

const PREVIEW_CODE_FIELDS = ["hair", "face", "skin", "outfit"];
const PREVIEW_GENDERS = new Set(["male", "female", "common"]);
const PREVIEW_TYPES = new Set(["hair", "face"]);

function normalizeApiPath(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  return text.startsWith("/") ? text : `/${text}`;
}

function getMapleApiBaseUrl() {
  return String(
    process.env.NEXON_MAPLE_API_BASE_URL || "https://open.api.nexon.com/maplestory/v1"
  ).replace(/\/+$/, "");
}

function getMapleApiKey() {
  return String(process.env.NEXON_OPEN_API_KEY || "").trim();
}

function getPreviewRendererTemplate() {
  return String(process.env.MAPLE_PREVIEW_RENDERER_URL_TEMPLATE || "").trim();
}

function getMaplePaths() {
  return {
    id: normalizeApiPath(process.env.NEXON_MAPLE_ID_PATH || "/id"),
    basic: normalizeApiPath(process.env.NEXON_MAPLE_BASIC_PATH || "/character/basic"),
    beauty: normalizeApiPath(process.env.NEXON_MAPLE_BEAUTY_PATH || "/character/beauty-equipment"),
    cashEquipment: normalizeApiPath(process.env.NEXON_MAPLE_CASH_EQUIPMENT_PATH || "/character/cashitem-equipment"),
  };
}

function buildApiUrl(path, query = {}) {
  const url = new URL(`${getMapleApiBaseUrl()}${path}`);
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      url.searchParams.set(key, String(value));
    }
  });
  return url.toString();
}

function normalizePreviewCode(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits ? digits.padStart(8, "0").slice(-8) : "";
}

function normalizePreviewText(value, fallback = "") {
  return String(value || fallback).trim().slice(0, 80);
}

function normalizePreviewSpec(query = {}) {
  const type = String(query.type || "").trim().toLowerCase();
  const gender = String(query.gender || "").trim().toLowerCase();
  const spec = {
    type: PREVIEW_TYPES.has(type) ? type : "hair",
    gender: PREVIEW_GENDERS.has(gender) ? gender : "common",
    hair: normalizePreviewCode(query.hair),
    face: normalizePreviewCode(query.face),
    skin: normalizePreviewCode(query.skin),
    outfit: normalizePreviewCode(query.outfit),
    hairName: normalizePreviewText(query.hairName, "hair"),
    faceName: normalizePreviewText(query.faceName, "face"),
    skinName: normalizePreviewText(query.skinName, "skin"),
    outfitName: normalizePreviewText(query.outfitName, "outfit"),
  };

  return spec;
}

function hasRequiredPreviewCodes(spec) {
  return PREVIEW_CODE_FIELDS.every((field) => Boolean(spec[field]));
}

function applyPreviewRendererTemplate(template, spec) {
  return template.replace(/\{([a-zA-Z]+)\}/g, (match, rawKey) => {
    const key = rawKey.trim();
    if (!Object.prototype.hasOwnProperty.call(spec, key)) return match;
    return encodeURIComponent(String(spec[key] || ""));
  });
}

function escapeSvgText(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildPreviewFallbackSvg(spec) {
  const title = spec.type === "face" ? spec.faceName : spec.hairName;
  const label = `${spec.gender.toUpperCase()} ${spec.type.toUpperCase()} PREVIEW`;
  const codeLabel = `${spec.hair || "--------"} / ${spec.face || "--------"} / ${spec.skin || "--------"} / ${spec.outfit || "--------"}`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="720" viewBox="0 0 720 720">
  <defs>
    <radialGradient id="bg" cx="50%" cy="18%" r="78%">
      <stop offset="0%" stop-color="#fff9ef"/>
      <stop offset="54%" stop-color="#efe5d7"/>
      <stop offset="100%" stop-color="#d8c8b7"/>
    </radialGradient>
    <radialGradient id="glow" cx="50%" cy="34%" r="42%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.92"/>
      <stop offset="72%" stop-color="#ffffff" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="frame" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fff3db"/>
      <stop offset="100%" stop-color="#b99065"/>
    </linearGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="150%">
      <feDropShadow dx="0" dy="18" stdDeviation="18" flood-color="#6f4a2e" flood-opacity="0.24"/>
    </filter>
  </defs>
  <rect width="720" height="720" rx="42" fill="url(#bg)"/>
  <rect x="38" y="38" width="644" height="644" rx="34" fill="none" stroke="url(#frame)" stroke-width="4" opacity="0.72"/>
  <circle cx="360" cy="260" r="220" fill="url(#glow)"/>
  <g opacity="0.24" stroke="#8d6a4b" stroke-width="2" fill="none">
    <circle cx="360" cy="334" r="232"/>
    <circle cx="360" cy="334" r="194"/>
    <path d="M128 334H592M360 102V566M196 170L524 498M524 170L196 498"/>
  </g>
  <g filter="url(#shadow)">
    <ellipse cx="360" cy="582" rx="108" ry="22" fill="#8d6a4b" opacity="0.18"/>
    <path d="M274 526c12-76 36-126 86-126s74 50 86 126c-45 28-127 28-172 0z" fill="#f6f0e8" stroke="#8a6a50" stroke-width="8"/>
    <path d="M285 306c-8-72 30-126 75-126s83 54 75 126c-7 62-41 94-75 94s-68-32-75-94z" fill="#fff7ef" stroke="#8a6a50" stroke-width="8"/>
    <path d="M238 254c33-92 91-132 158-112 49 15 78 57 88 116-32-30-68-44-112-33-45 11-85 19-134 29z" fill="#d2b08b" stroke="#8a6a50" stroke-width="8" stroke-linejoin="round"/>
    <path d="M304 303c16 13 33 13 50 0M366 303c17 13 34 13 50 0" stroke="#8a6a50" stroke-width="8" stroke-linecap="round"/>
    <path d="M350 340c8 7 13 7 20 0" stroke="#8a6a50" stroke-width="6" stroke-linecap="round"/>
  </g>
  <g font-family="Arial, sans-serif" text-anchor="middle">
    <text x="360" y="90" fill="#7a5639" font-size="26" font-weight="800" letter-spacing="3">${escapeSvgText(label)}</text>
    <text x="360" y="630" fill="#3f3026" font-size="30" font-weight="900">${escapeSvgText(title)}</text>
    <text x="360" y="662" fill="#7a6a5b" font-size="18" font-weight="700">${escapeSvgText("renderer endpoint fallback")}</text>
    <text x="360" y="690" fill="#9a8067" font-size="15" font-weight="700">${escapeSvgText(codeLabel)}</text>
  </g>
</svg>`;
}

async function callMapleApi(path, query = {}) {
  const apiKey = getMapleApiKey();
  if (!apiKey) {
    const error = new Error("NEXON_OPEN_API_KEY is not configured.");
    error.statusCode = 500;
    throw error;
  }

  const timeoutMs = Math.max(1, Number(process.env.NEXON_MAPLE_FETCH_TIMEOUT_MS) || 12000);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(buildApiUrl(path, query), {
      headers: {
        "x-nxopen-api-key": apiKey,
      },
      signal: controller.signal,
    });

    const text = await response.text();
    let payload = null;

    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = text;
    }

    if (!response.ok) {
      const error = new Error(
        typeof payload === "object" && payload?.message
          ? payload.message
          : `Maple API request failed with status ${response.status}.`
      );
      error.statusCode = response.status;
      error.details = payload;
      throw error;
    }

    return payload;
  } catch (error) {
    if (controller.signal.aborted) {
      const timeoutError = new Error("Maple Open API request timed out.");
      timeoutError.statusCode = 504;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function readNestedText(container, keys = []) {
  for (const key of keys) {
    const value = container?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function readNestedObject(container, keys = []) {
  for (const key of keys) {
    const value = container?.[key];
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  }
  return null;
}

function readNestedNumberLike(container, keys = []) {
  for (const key of keys) {
    const value = container?.[key];
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function parseAppearanceInfo(source, kind, options = {}) {
  const preferAdditional = Boolean(options?.preferAdditional);
  const primaryObjectCandidates = kind === "hair"
    ? ["character_hair", "additional_character_hair", "hair", "hair_info"]
    : ["character_face", "additional_character_face", "face", "face_info"];
  const additionalFirstObjectCandidates = kind === "hair"
    ? ["additional_character_hair", "character_hair", "hair", "hair_info"]
    : ["additional_character_face", "character_face", "face", "face_info"];
  const objectCandidates = preferAdditional ? additionalFirstObjectCandidates : primaryObjectCandidates;

  const flatNameCandidates = kind === "hair"
    ? ["character_hair_name", "hair_name", "hairName"]
    : ["character_face_name", "face_name", "faceName"];

  const flatImageCandidates = kind === "hair"
    ? ["character_hair_icon", "hair_icon", "hairIcon", "character_hair_image", "hair_image"]
    : ["character_face_icon", "face_icon", "faceIcon", "character_face_image", "face_image"];

  const flatCodeCandidates = kind === "hair"
    ? ["character_hair_code", "hair_code", "hairCode", "code", "item_code", "itemCode"]
    : ["character_face_code", "face_code", "faceCode", "code", "item_code", "itemCode"];

  const nested = readNestedObject(source, objectCandidates);
  const name = nested
    ? readNestedText(nested, ["hair_name", "face_name", "name"])
    : readNestedText(source, flatNameCandidates);
  const image = nested
    ? readNestedText(nested, ["hair_icon", "face_icon", "icon", "hair_image", "face_image", "image"])
    : readNestedText(source, flatImageCandidates);
  const code = nested
    ? readNestedNumberLike(nested, ["hair_code", "face_code", "code", "item_code", "itemCode"])
    : readNestedNumberLike(source, flatCodeCandidates);
  const baseColor = nested
    ? readNestedText(nested, ["base_color", "baseColor", "hair_base_color", "face_base_color"])
    : readNestedText(source, ["base_color", "baseColor", "hair_base_color", "face_base_color"]);
  const mixColor = nested
    ? readNestedText(nested, ["mix_color", "mixColor", "hair_mix_color", "face_mix_color"])
    : readNestedText(source, ["mix_color", "mixColor", "hair_mix_color", "face_mix_color"]);
  const mixRateText = nested
    ? readNestedNumberLike(nested, ["mix_rate", "mixRate", "hair_mix_rate", "face_mix_rate"])
    : readNestedNumberLike(source, ["mix_rate", "mixRate", "hair_mix_rate", "face_mix_rate"]);
  const mixRate = Number.parseInt(String(mixRateText || "").replace(/[^\d.-]/g, ""), 10);
  const inferredCodeFromImage = image ? String(image).match(/(\d{5,8})/)?.[1] || "" : "";

  return {
    name,
    image,
    code: code || inferredCodeFromImage,
    baseColor,
    mixColor,
    mixRate: Number.isFinite(mixRate) ? Math.max(0, Math.min(100, mixRate)) : null,
  };
}

function buildProfileBundle(basic = {}, beauty = {}, requestedWorld = "") {
  const jobName = readNestedText(basic, ["character_class", "character_class_level"]) || "";
  const beautyGender = readNestedText(beauty, ["character_gender"]) || "";
  const basicGender = readNestedText(basic, ["character_gender"]) || "";
  const characterGender = beautyGender || basicGender || "";
  const isZeroJob = /제로/.test(jobName);
  const hair = parseAppearanceInfo(beauty, "hair", { preferAdditional: false });
  const face = parseAppearanceInfo(beauty, "face", { preferAdditional: false });
  const zeroAppearanceSources = isZeroJob ? {
    alpha: {
      hair: parseAppearanceInfo(beauty, "hair", { preferAdditional: false }),
      face: parseAppearanceInfo(beauty, "face", { preferAdditional: false }),
    },
    beta: {
      hair: parseAppearanceInfo(beauty, "hair", { preferAdditional: true }),
      face: parseAppearanceInfo(beauty, "face", { preferAdditional: true }),
    },
  } : null;
  return {
    ok: true,
    apiVersion: "2026-06-15-appearance-color-v1",
    characterName: readNestedText(basic, ["character_name"]) || "",
    worldName: readNestedText(basic, ["world_name"]) || requestedWorld || "",
    characterGender,
    jobName,
    level: basic?.character_level || "",
    guildName: readNestedText(basic, ["character_guild_name"]) || "",
    unionSummary: "",
    rankingSummary: "",
    characterImage: readNestedText(basic, ["character_image"]) || "",
    ocid: readNestedText(basic, ["ocid"]) || "",
    hair,
    face,
    zeroAppearanceSources,
  };
}

const openIdProfileOcids = new WeakMap();
mapleRouter.use("/open-id", createNexonOpenIdRouter(async (character) => {
  const paths = getMaplePaths();
  const { ocid } = await resolveMapleOcid(character.characterName, (query) => callMapleApi(paths.id, query));
  if (!ocid) throw new Error("Character identifier was not returned.");
  const [basic, beauty] = await Promise.all([
    callMapleApi(paths.basic, { ocid }),
    callMapleApi(paths.beauty, { ocid }),
  ]);
  const actualWorld = readNestedText(basic, ["world_name"]);
  if (actualWorld && actualWorld !== character.worldName) throw new Error("Character world has changed.");
  const profile = buildProfileBundle(basic, beauty, character.worldName);
  openIdProfileOcids.set(character, ocid);
  delete profile.ocid;
  return profile;
}, (kind, req, res, character, sessionKey) => {
  const ocid = openIdProfileOcids.get(character);
  if (!ocid) return res.status(409).json({ ok: false, code: "profileRequired" });
  return serveCoodi(kind, req, res, character.characterName, sessionKey, ocid);
}));

mapleRouter.get("/ping", (_req, res) => {
  res.set("Cache-Control", "no-store");
  return res.json({ ok: true });
});

const PROFILE_CACHE_TTL_MS = 45 * 1000;
const OCID_CACHE_TTL_MS = 15 * 60 * 1000;
const profileCache = new Map();
const ocidCache = new Map();
const coodiCache = new Map();
const coodiRequests = new Map();
const CASH_EQUIPMENT_GROUPS = [
  "cash_item_equipment_base",
  "cash_item_equipment_preset_1",
  "cash_item_equipment_preset_2",
  "cash_item_equipment_preset_3",
  "additional_cash_item_equipment_base",
  "additional_cash_item_equipment_preset_1",
  "additional_cash_item_equipment_preset_2",
  "additional_cash_item_equipment_preset_3",
  "world_share_master_label_base",
];

function readMemoryCache(cache, key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function writeMemoryCache(cache, key, value, ttlMs, maxEntries) {
  cache.delete(key);
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  while (cache.size > maxEntries) cache.delete(cache.keys().next().value);
}

async function resolveMapleOcid(characterName, loadIdentity) {
  const key = characterName.toLocaleLowerCase();
  const cached = readMemoryCache(ocidCache, key);
  if (cached) return { ocid: cached, cacheState: "HIT" };

  const idPayload = await loadIdentity({ character_name: characterName });
  const ocid = readNestedText(idPayload, ["ocid"]);
  if (ocid) writeMemoryCache(ocidCache, key, ocid, OCID_CACHE_TTL_MS, 1000);
  return { ocid, idPayload, cacheState: "MISS" };
}

function isRecentCoodiDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const requestedDay = Date.parse(date);
  if (!Number.isFinite(requestedDay) || new Date(requestedDay).toISOString().slice(0, 10) !== date) {
    return false;
  }

  const dayMs = 86_400_000;
  const kstDay = Math.floor((Date.now() + 9 * 3_600_000) / dayMs) * dayMs;
  const age = kstDay - requestedDay;
  return age >= dayMs && age <= 9 * dayMs;
}

function normalizeCoodiEquipment(payload, requestedDate) {
  const snapshotDate = readNestedText(payload, ["date"]) || null;
  if (snapshotDate && requestedDate && snapshotDate.slice(0, 10) !== requestedDate) return null;

  // Keep base and preset groups separate until the active equipment rules are verified.
  const groups = {};
  for (const key of CASH_EQUIPMENT_GROUPS) {
    const items = payload?.[key];
    if (!Array.isArray(items)) continue;
    groups[key] = items.filter((item) => readNestedText(item, ["cash_item_name"])).map((item) => ({
      part: readNestedText(item, ["cash_item_equipment_part"]),
      slot: readNestedText(item, ["cash_item_equipment_slot"]),
      name: readNestedText(item, ["cash_item_name"]),
      label: readNestedText(item, ["cash_item_label"]),
      gender: readNestedText(item, ["item_gender"]),
    }));
  }
  if (!Object.keys(groups).length) return null;

  return {
    ok: true,
    requestedDate: requestedDate ?? null,
    snapshotDate,
    lookMode: readNestedText(payload, ["character_look_mode"]) || null,
    presetNo: Number.isInteger(payload?.preset_no) ? payload.preset_no : null,
    worldShareActive: readNestedText(payload, ["world_share_master_label_activate_flag"]) === "1",
    groups,
  };
}

function readCoodiSnapshot(cacheKey, ttlMs, load) {
  const key = JSON.stringify(cacheKey);
  const cached = readMemoryCache(coodiCache, key);
  if (cached) return cached;
  const pending = coodiRequests.get(key);
  if (pending) return pending;

  const request = load()
    .then((payload) => {
      if (payload) writeMemoryCache(coodiCache, key, payload, ttlMs, 400);
      return payload;
    })
    .finally(() => coodiRequests.delete(key));
  coodiRequests.set(key, request);
  return request;
}

async function loadCoodiData(kind, ocid, date, scope) {
  const paths = getMaplePaths();
  const query = { ocid, date };
  const ttl = date ? 10 * 60 * 1000 : PROFILE_CACHE_TTL_MS;
  const cacheKey = [scope, ocid, date ?? null];
  if (kind === "equipment") {
    return readCoodiSnapshot([...cacheKey, "equipment"], ttl, async () =>
      normalizeCoodiEquipment(await callMapleApi(paths.cashEquipment, query), date)
    );
  }

  const basic = await readCoodiSnapshot([...cacheKey, "basic"], ttl, async () => {
    const payload = await callMapleApi(paths.basic, query);
    if (readNestedText(payload, ["date"]).slice(0, 10) === date && readNestedText(payload, ["character_image"])) return payload;
    return null;
  });
  if (!basic) return null;
  const preview = { ok: true, snapshotDate: date, characterImage: readNestedText(basic, ["character_image"]) };
  if (kind === "preview") return preview;

  const [beauty, equipment] = await Promise.all([
    readCoodiSnapshot([...cacheKey, "beauty"], ttl, async () => {
      const payload = await callMapleApi(paths.beauty, query);
      if (readNestedText(payload, ["date"]).slice(0, 10) !== date) return null;
      if (!readNestedObject(payload, ["character_hair", "character_face", "additional_character_hair", "additional_character_face"])) return null;
      return payload;
    }),
    loadCoodiData("equipment", ocid, date, scope),
  ]);
  if (!beauty || !equipment || equipment.snapshotDate?.slice(0, 10) !== date) return null;
  const job = readNestedText(basic, ["character_class"]);
  const dressUp = job === "엔젤릭버스터" && equipment.lookMode === "1";
  const readLook = (prefix = "") => ({
    hair: parseAppearanceInfo({ character_hair: beauty[prefix + "character_hair"] }, "hair"),
    face: parseAppearanceInfo({ character_face: beauty[prefix + "character_face"] }, "face"),
  });
  const normal = readLook();
  const additional = readLook("additional_");
  const { hair, face } = dressUp ? additional : normal;
  if (!hair.name && !face.name) return null;
  const zeroAppearanceSources = /제로/.test(job) ? { alpha: normal, beta: additional } : null;
  const characterGender = readNestedText(beauty, ["character_gender"]) || readNestedText(basic, ["character_gender"]);
  return { ...preview, hair, face, characterGender, zeroAppearanceSources, equipment };
}

async function serveCoodi(kind, req, res, characterName, scope, sessionOcid) {
  const { date } = req.query;
  if (!characterName) {
    return res.status(400).json({ ok: false, code: "invalidCharacter", message: "characterName is required." });
  }
  if ((date !== undefined || kind !== "equipment") && !isRecentCoodiDate(date)) {
    return res.status(400).json({
      ok: false,
      code: "invalidDate",
      message: "Use a YYYY-MM-DD date from the previous nine days in KST, or omit date for the latest equipment.",
    });
  }

  try {
    const { id } = getMaplePaths();
    const ocid = sessionOcid || (await resolveMapleOcid(characterName, (query) => callMapleApi(id, query))).ocid;
    if (!ocid) return res.status(404).json({ ok: false, code: "characterNotFound" });

    const snapshot = await loadCoodiData(kind, ocid, date, scope);
    if (!snapshot) {
      const code = kind === "equipment" ? "invalidPayload" : "noSnapshot";
      return res.status(kind === "equipment" ? 502 : 404).json({ ok: false, code });
    }
    return res.json(snapshot);
  } catch (error) {
    const upstreamCode = error.details?.error?.name;
    if (upstreamCode === "OPENAPI00009") return res.status(503).json({ ok: false, code: "dataPending" });
    if (error.statusCode === 429) return res.status(429).json({ ok: false, code: "rateLimited" });
    if (error.statusCode === 504) return res.status(504).json({ ok: false, code: "timeout" });
    return res.status(502).json({ ok: false, code: "unavailable" });
  }
}

for (const kind of ["equipment", "preview", "detail"]) {
  mapleRouter.get("/coodi-" + kind, (req, res) => {
    res.set("Cache-Control", "no-store");
    const { characterName } = req.query;
    return serveCoodi(kind, req, res, typeof characterName === "string" ? characterName.trim() : "", "public");
  });
}

mapleRouter.get("/profile-bundle", async (req, res, next) => {
  const started = performance.now();
  const timings = {};
  let profileCacheState = "MISS";
  let ocidCacheState = "SKIP";
  const timedCall = async (name, path, query) => {
    const phaseStarted = performance.now();
    try {
      return await callMapleApi(path, query);
    } finally {
      timings[name] = performance.now() - phaseStarted;
    }
  };
  const setServerTiming = () => {
    const phases = [`profile_cache;desc="${profileCacheState}"`, `ocid_cache;desc="${ocidCacheState}"`];
    phases.push(...["id", "basic", "beauty"]
      .filter((name) => timings[name] !== undefined)
      .map((name) => `${name};dur=${timings[name].toFixed(1)}`));
    phases.push(`total;dur=${(performance.now() - started).toFixed(1)}`);
    res.set("Server-Timing", phases.join(", "));
  };

  try {
    res.set("Cache-Control", "no-store");
    const worldName = String(req.query.world || "").trim();
    const characterName = String(req.query.characterName || req.query.name || "").trim();
    const paths = getMaplePaths();

    if (!characterName) {
      setServerTiming();
      return res.status(400).json({
        ok: false,
        message: "characterName is required.",
      });
    }

    const characterKey = characterName.toLocaleLowerCase();
    const profileKey = `${worldName.toLocaleLowerCase()}::${characterKey}`;
    const cachedProfile = readMemoryCache(profileCache, profileKey);
    if (cachedProfile) {
      profileCacheState = "HIT";
      setServerTiming();
      return res.json(cachedProfile);
    }

    const { ocid, idPayload, cacheState } = await resolveMapleOcid(characterName, (query) => {
      ocidCacheState = "MISS";
      return timedCall("id", paths.id, query);
    });
    ocidCacheState = cacheState;

    if (!ocid) {
      setServerTiming();
      return res.status(404).json({
        ok: false,
        message: "Character ocid was not found from Maple Open API.",
        details: idPayload,
      });
    }

    const [basicPayload, beautyPayload] = await Promise.all([
      timedCall("basic", paths.basic, { ocid }),
      timedCall("beauty", paths.beauty, { ocid }),
    ]);

    const bundle = buildProfileBundle(
      { ...basicPayload, ocid },
      beautyPayload,
      worldName
    );
    writeMemoryCache(profileCache, profileKey, bundle, PROFILE_CACHE_TTL_MS, 200);
    setServerTiming();
    return res.json(bundle);
  } catch (error) {
    setServerTiming();
    if (error.statusCode === 504) {
      return res.status(504).json({ ok: false, message: error.message });
    }
    return next(error);
  }
});

mapleRouter.get("/appearance-preview.svg", async (req, res, next) => {
  try {
    const spec = normalizePreviewSpec(req.query);

    if (!hasRequiredPreviewCodes(spec)) {
      return res.status(400).type("image/svg+xml").send(buildPreviewFallbackSvg({
        ...spec,
        hairName: "missing hair code",
        faceName: "missing face code",
      }));
    }

    const rendererTemplate = getPreviewRendererTemplate();
    if (rendererTemplate) {
      return res.redirect(302, applyPreviewRendererTemplate(rendererTemplate, spec));
    }

    res.set("Cache-Control", "no-store");
    return res.type("image/svg+xml").send(buildPreviewFallbackSvg({
      ...spec,
      hairName: "renderer not configured",
      faceName: "set MAPLE_PREVIEW_RENDERER_URL_TEMPLATE",
    }));
  } catch (error) {
    return next(error);
  }
});

mapleRouter.get("/appearance-preview", (req, res) => {
  const spec = normalizePreviewSpec(req.query);
  const rendererTemplate = getPreviewRendererTemplate();

  return res.json({
    ok: true,
    configured: Boolean(rendererTemplate),
    renderer: rendererTemplate ? "external-template" : "not-configured",
    imageUrl: `/api/maple/appearance-preview.svg?${new URLSearchParams(spec).toString()}`,
    rendererUrl: rendererTemplate ? applyPreviewRendererTemplate(rendererTemplate, spec) : "",
    spec,
  });
});
