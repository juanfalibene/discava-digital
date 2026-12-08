// =============================================================================
// UTILIDAD: DiscogsCache.js
// Responsabilidad: Caché local en localStorage por release_id (con TTL) y cola
// con control de concurrencia/ritmo para respetar el rate limit de Discogs.
// =============================================================================

import { fetchRelease } from "../models/SingleModel.js";

const CACHE_KEY = "discava_7inch_cache_v1";
const CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 días
const REQUEST_INTERVAL_MS = 1100; // ~54 req/min máximo (por debajo del límite de Discogs)
const RATE_LIMIT_BACKOFF_MS = 6000;

let memoryCache = null;
const pendingPromises = new Map();
const fetchQueue = [];
let isProcessingQueue = false;
let lastRequestTimestamp = 0;

/**
 * Lee el mapa de caché desde localStorage de forma segura.
 */
function loadCacheMap() {
  if (memoryCache) return memoryCache;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    memoryCache = raw ? JSON.parse(raw) : {};
  } catch (error) {
    console.warn("[DiscogsCache] Error leyendo localStorage, reiniciando caché:", error);
    memoryCache = {};
  }
  return memoryCache;
}

/**
 * Persiste el mapa de caché en localStorage.
 */
function persistCacheMap(map) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(map));
  } catch (error) {
    console.warn("[DiscogsCache] No se pudo guardar en localStorage:", error);
  }
}

/**
 * Devuelve la entrada cacheada si existe y no ha expirado su TTL.
 */
export function getCachedRelease(releaseId) {
  if (!releaseId) return null;
  const map = loadCacheMap();
  const entry = map[String(releaseId)];
  if (!entry || !entry.fetchedAt) return null;

  if (Date.now() - entry.fetchedAt > CACHE_TTL_MS) {
    return null;
  }
  return entry.data ?? null;
}

/**
 * Extrae y guarda solo los campos necesarios de la respuesta de /releases/{id}.
 */
export function setCachedRelease(releaseId, releaseData) {
  if (!releaseId || !releaseData) return null;
  const map = loadCacheMap();

  const compactData = {
    id: releaseData.id ?? releaseId,
    cover: releaseData.images?.[0]?.uri ?? releaseData.thumb ?? null,
    tracklist: Array.isArray(releaseData.tracklist)
      ? releaseData.tracklist
          .filter((t) => t && t.type_ !== "heading" && t.title)
          .map((t) => ({
            position: t.position || "",
            title: t.title,
            duration: t.duration || "",
          }))
      : [],
    videos: Array.isArray(releaseData.videos)
      ? releaseData.videos
          .filter((v) => v && v.uri)
          .map((v) => ({
            title: v.title || "",
            uri: v.uri,
            duration: v.duration || 0,
          }))
      : [],
    discogsUri: releaseData.uri ?? null,
    year: releaseData.year ?? null,
  };

  map[String(releaseId)] = {
    fetchedAt: Date.now(),
    data: compactData,
  };
  persistCacheMap(map);
  return compactData;
}

/**
 * Limpia toda la caché de releases 7".
 */
export function clearReleaseCache() {
  memoryCache = {};
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch (error) {
    console.warn("[DiscogsCache] Error limpiando localStorage:", error);
  }
}

/**
 * Devuelve estadísticas básicas de la caché actual.
 */
export function getCacheCount() {
  const map = loadCacheMap();
  return Object.keys(map).filter((id) => getCachedRelease(id) !== null).length;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function processQueue() {
  if (isProcessingQueue) return;
  isProcessingQueue = true;

  while (fetchQueue.length > 0) {
    const task = fetchQueue.shift();
    const { releaseId, resolve, reject } = task;

    // Comprobar caché de nuevo por si se resolvió mientras esperaba en cola
    const cached = getCachedRelease(releaseId);
    if (cached) {
      resolve(cached);
      continue;
    }

    const elapsed = Date.now() - lastRequestTimestamp;
    if (elapsed < REQUEST_INTERVAL_MS) {
      await sleep(REQUEST_INTERVAL_MS - elapsed);
    }

    try {
      lastRequestTimestamp = Date.now();
      const rawData = await fetchRelease(releaseId);
      const compact = setCachedRelease(releaseId, rawData);
      resolve(compact);
    } catch (error) {
      const isRateLimit = error?.message?.includes("429");
      if (isRateLimit) {
        console.warn(`[DiscogsCache] Rate limit (429) en ${releaseId}. Esperando ${RATE_LIMIT_BACKOFF_MS}ms...`);
        await sleep(RATE_LIMIT_BACKOFF_MS);
        try {
          lastRequestTimestamp = Date.now();
          const retryData = await fetchRelease(releaseId);
          const compact = setCachedRelease(releaseId, retryData);
          resolve(compact);
        } catch (retryError) {
          reject(retryError);
        }
      } else {
        reject(error);
      }
    } finally {
      pendingPromises.delete(String(releaseId));
    }
  }

  isProcessingQueue = false;
}

/**
 * Encola la petición de un release_id respetando caché, deduplicación y rate limit.
 * @param {number|string} releaseId
 * @param {object} options - { priority: boolean, forceRefresh: boolean }
 */
export function enqueueReleaseFetch(releaseId, { priority = false, forceRefresh = false } = {}) {
  const key = String(releaseId);

  if (!forceRefresh) {
    const cached = getCachedRelease(key);
    if (cached) return Promise.resolve(cached);
  }

  if (pendingPromises.has(key)) {
    return pendingPromises.get(key);
  }

  const promise = new Promise((resolve, reject) => {
    const task = { releaseId: key, resolve, reject };
    if (priority) {
      fetchQueue.unshift(task);
    } else {
      fetchQueue.push(task);
    }
    processQueue();
  });

  pendingPromises.set(key, promise);
  return promise;
}

