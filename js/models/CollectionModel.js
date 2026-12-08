// =============================================================================
// MODELO: CollectionModel.js
// Responsabilidad: Cargar el JSON local de singles 7", normalizar datos,
// filtrar/ordenar, generar tracklist de respaldo y construir enlaces a YouTube/Spotify.
// =============================================================================

import { findMatchingVideos } from "./SingleModel.js";
import { getCachedRelease } from "../utils/DiscogsCache.js";

const COLLECTION_JSON_URL = "./json/discogs-coleccion-7-pulgadas-v2.json";
const WANTLIST_JSON_URL = "./json/discogs-wantlist-7-pulgadas.json";

/**
 * Carga y normaliza la colección y la wantlist de 7" desde los JSON locales.
 */
export async function loadCollection() {
  const [collectionRes, wantlistRes] = await Promise.all([
    fetch(COLLECTION_JSON_URL),
    fetch(WANTLIST_JSON_URL),
  ]);

  if (!collectionRes.ok) {
    throw new Error(`No se pudo cargar la colección (${collectionRes.status})`);
  }
  if (!wantlistRes.ok) {
    throw new Error(`No se pudo cargar la wantlist (${wantlistRes.status})`);
  }

  const [rawCollection, rawWantlist] = await Promise.all([
    collectionRes.json(),
    wantlistRes.json(),
  ]);

  if (!Array.isArray(rawCollection) || !Array.isArray(rawWantlist)) {
    throw new Error("El formato de los JSON de 7\" no es un array válido.");
  }

  return [
    ...rawCollection.map((item) => normalizeRecord(item, "collection")),
    ...rawWantlist.map((item) => normalizeRecord(item, "wantlist")),
  ];
}

/**
 * Normaliza un registro del export de Discogs (colección o wantlist) manejando nulls.
 */
export function normalizeRecord(raw, source = "collection") {
  const releaseId = raw.release_id ?? null;
  const artist = raw.Artist ? String(raw.Artist).trim() : "Unknown Artist";
  const title = raw.Title ? String(raw.Title).trim() : "Untitled";
  const label = raw.Label ? String(raw.Label).trim() : "Unknown Label";
  const released = typeof raw.Released === "number" && raw.Released > 0 ? raw.Released : null;
  const catalogNumber = raw["Catalog#"] ? String(raw["Catalog#"]).trim() : "N/A";
  const mediaCondition = raw["Collection Media Condition"]
    ? String(raw["Collection Media Condition"]).trim()
    : null;
  const sleeveCondition = raw["Collection Sleeve Condition"]
    ? String(raw["Collection Sleeve Condition"]).trim()
    : null;
  const dateAdded = raw["Date Added"] ? String(raw["Date Added"]).trim() : "";

  return {
    releaseId,
    source,
    artist,
    title,
    label,
    released,
    catalogNumber,
    mediaCondition,
    sleeveCondition,
    dateAdded,
    fallbackTracks: parseFallbackTracklist(title),
  };
}

/**
 * Genera un tracklist de respaldo a partir del campo Title si contiene '/'.
 */
export function parseFallbackTracklist(title) {
  if (!title) return [];
  const parts = title
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length <= 1) {
    return [{ position: "A", title: title.trim(), duration: "", isFallback: true }];
  }

  const sides = ["A", "B", "C", "D"];
  return parts.map((part, index) => ({
    position: sides[index] ?? String(index + 1),
    title: part,
    duration: "",
    isFallback: true,
  }));
}

/**
 * Genera una URL limpia de búsqueda en YouTube sin inventar IDs.
 */
export function buildYouTubeSearchUrl(artist, trackTitle) {
  const query = `${artist} ${trackTitle}`.trim();
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

/**
 * Genera una URL limpia de búsqueda en Spotify sin inventar IDs ni URLs directas.
 */
export function buildSpotifySearchUrl(artist, trackTitle) {
  const query = `${artist} ${trackTitle}`.trim();
  return `https://open.spotify.com/search/${encodeURIComponent(query)}`;
}

/**
 * Combina el registro base con los datos cacheados/API de Discogs para obtener
 * portada, tracklist y enlaces de YouTube y Spotify por corte.
 */
export function resolveReleaseDetails(record, apiData = null) {
  const data = apiData ?? getCachedRelease(record.releaseId);
  const tracklist =
    data?.tracklist && data.tracklist.length > 0
      ? data.tracklist.map((t) => ({ ...t, isFallback: false }))
      : record.fallbackTracks;

  const videos = data?.videos ?? [];

  const tracksWithLinks = tracklist.map((track) => {
    const matched = findMatchingVideos(track, videos);
    const directYouTubeUrl = matched[0]?.uri ?? null;

    return {
      ...track,
      directYouTubeUrl,
      youtubeSearchUrl: buildYouTubeSearchUrl(record.artist, track.title),
      spotifySearchUrl: buildSpotifySearchUrl(record.artist, track.title),
    };
  });

  // Si hay videos en Discogs que no coincidieron por nombre exacto con un track,
  // los exponemos como videos del lanzamiento para poder reproducirlos igualmente.
  const fallbackReleaseVideo = videos[0]?.uri ?? null;

  return {
    cover: data?.cover || null,
    discogsUri: data?.discogsUri || (record.releaseId ? `https://www.discogs.com/release/${record.releaseId}` : null),
    videos,
    fallbackReleaseVideo,
    tracks: tracksWithLinks,
    isEnriched: Boolean(data),
  };
}

/**
 * Extrae las opciones únicas de condición de vinilo presentes en el dataset.
 */
export function getUniqueConditions(records) {
  const set = new Set();
  records.forEach((r) => {
    if (r.mediaCondition) set.add(r.mediaCondition);
  });
  return Array.from(set);
}

/**
 * Filtra y ordena la colección en cliente de forma instantánea.
 */
export function filterAndSortCollection(records, filters) {
  const {
    source = "all",
    decade = "all",
    condition = "all",
    query = "",
    sort = "year-desc",
  } = filters;

  const q = query.trim().toLowerCase();

  const filtered = records.filter((record) => {
    if (source !== "all" && record.source !== source) {
      return false;
    }

    if (decade !== "all") {
      if (decade === "unknown") {
        if (record.released !== null) return false;
      } else {
        if (record.released === null) return false;
        const startYear = Number(decade);
        if (decade === "1990") {
          if (record.released < 1990) return false;
        } else if (record.released < startYear || record.released >= startYear + 10) {
          return false;
        }
      }
    }

    if (condition !== "all") {
      if (condition === "unknown") {
        if (record.mediaCondition !== null) return false;
      } else if (record.mediaCondition !== condition) {
        return false;
      }
    }

    if (q) {
      const cached = getCachedRelease(record.releaseId);
      const trackTitles = cached?.tracklist?.map((t) => t.title.toLowerCase()).join(" ") ?? "";
      const haystack = `${record.artist} ${record.title} ${record.label} ${record.catalogNumber} ${trackTitles}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    if (sort === "year-desc") {
      return (b.released ?? -1) - (a.released ?? -1);
    }
    if (sort === "year-asc") {
      return (a.released ?? 9999) - (b.released ?? 9999);
    }
    if (sort === "artist-asc") {
      return a.artist.localeCompare(b.artist);
    }
    if (sort === "date-desc") {
      return b.dateAdded.localeCompare(a.dateAdded);
    }
    return 0;
  });
}

