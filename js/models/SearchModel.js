// =============================================================================
// MODELO: SearchModel.js
// Responsabilidad: Comunicación con la API de Discogs y lógica de ordenamiento.
// No sabe nada del DOM ni del HTML. Solo trabaja con datos (objetos JS).
// =============================================================================

// --- Configuración de la API ---
const CONSUMER_KEY = "lcSCxdPmqTHIbWMiCmBT";
const CONSUMER_SECRET = "OKPFUYvAGKHMkxbCQjGqUIVOVkhFYBiX";
const AUTH_CONSUMER = `key=${CONSUMER_KEY}&secret=${CONSUMER_SECRET}`;
const BASE_URL = "https://api.discogs.com/database/";

// --- Función principal de búsqueda ---
// Construye la URL con todos los parámetros y devuelve los datos de la API.
// Devuelve: { pagination, results } o lanza un error.
const JAZZ_STYLES = new Set(["soul-jazz", "jazz-funk", "fusion", "latin-jazz"]);

export async function fetchReleases(
  query,
  genre,
  format,
  page = 1,
  label,
  searchType = "all"
) {
  const params = new URLSearchParams();
  params.set("type", "release");
  params.append("format", "Vinyl");
  params.append("format", `${format}"`);

  const trimmedQuery = (query || "").trim();
  if (trimmedQuery) {
    if (searchType === "artist") {
      params.set("artist", trimmedQuery);
    } else if (searchType === "title") {
      params.set("release_title", trimmedQuery);
    } else if (searchType === "label") {
      params.set("label", trimmedQuery);
    } else {
      params.set("q", trimmedQuery);
    }
  }

  // Mantiene el foco en música negra / analógica (Funk/Soul y Jazz) sin incluir House/Electronic
  const cleanStyle = genre ? decodeURIComponent(genre.replace(/\+/g, " ")).trim() : "funk / soul";
  const normalizedStyle = cleanStyle.toLowerCase();

  if (JAZZ_STYLES.has(normalizedStyle)) {
    params.set("genre", "Jazz");
    params.set("style", cleanStyle);
  } else {
    params.set("genre", "Funk / Soul");
    if (normalizedStyle !== "funk / soul") {
      params.set("style", cleanStyle);
    }
  }

  if (label !== undefined) {
    params.set("label", label);
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  params.set("per_page", "25");

  const url = `${BASE_URL}search?${params.toString()}&${AUTH_CONSUMER}`;

  console.log("[Model] Fetching URL:", url);

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`API Error: ${response.status} ${response.statusText}`);
  }
  const data = await response.json();
  return data;
}

// --- Funciones de ordenamiento ---
// Ordenan una copia del array de resultados por año (más reciente primero).
export function sortByYear(results) {
  return [...results].sort((a, b) => b.year - a.year);
}

// Ordenan una copia del array de resultados por "wants" de la comunidad (más deseado primero).
export function sortByWant(results) {
  return [...results].sort((a, b) => {
    const wantA = a.community?.want ?? 0;
    const wantB = b.community?.want ?? 0;
    return wantB - wantA;
  });
}
