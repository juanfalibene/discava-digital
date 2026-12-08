// =============================================================================
// VISTA: CollectionView.js
// Responsabilidad: Renderizar la colección de 7", filtros, estados de carga/error
// y el modal de detalle con tracklist, reproductor YouTube y enlaces Spotify/YouTube.
// =============================================================================

import { getYouTubeId } from "../models/ListenModel.js";
import { isFavorite } from "../models/SingleModel.js";

const FALLBACK_COVER = "./img/cover.jpg?v=2";

export const dom = {
  searchInput: document.getElementById("collectionSearchInput"),
  folderPills: document.querySelectorAll(".folder-pill"),
  decadeSelect: document.getElementById("collectionDecadeFilter"),
  conditionSelect: document.getElementById("collectionConditionFilter"),
  sortSelect: document.getElementById("collectionSortSelect"),
  refreshCacheBtn: document.getElementById("collectionRefreshCacheBtn"),
  countStatus: document.getElementById("collectionCountStatus"),
  cacheStatus: document.getElementById("collectionCacheStatus"),
  errorBox: document.getElementById("collectionError"),
  grid: document.getElementById("collectionResults"),
  cardTemplate: document.getElementById("collection-card-template"),
  modal: document.getElementById("releaseModal"),
  modalBackdrop: document.getElementById("modalBackdrop"),
  modalCloseBtn: document.getElementById("modalCloseBtn"),
  modalBody: document.getElementById("modalBody"),
};

/**
 * Rellena el selector de condiciones de vinilo con las opciones reales del JSON.
 */
export function populateConditionOptions(conditions) {
  dom.conditionSelect.innerHTML = `<option value="all">All Conditions</option>`;
  conditions.forEach((cond) => {
    const opt = document.createElement("option");
    opt.value = cond;
    opt.textContent = cond;
    dom.conditionSelect.appendChild(opt);
  });
  const unknownOpt = document.createElement("option");
  unknownOpt.value = "unknown";
  unknownOpt.textContent = "Not Specified";
  dom.conditionSelect.appendChild(unknownOpt);
}

/**
 * Actualiza los contadores de estado y caché.
 */
export function updateStatusBar(visibleCount, totalCount, cachedCount) {
  dom.countStatus.textContent = `Showing ${visibleCount} of ${totalCount} singles`;
  dom.cacheStatus.textContent = `Cached: ${cachedCount}/${totalCount} releases`;
}

/**
 * Muestra u oculta un mensaje de error global.
 */
export function showError(message) {
  if (!message) {
    dom.errorBox.classList.add("hide-div");
    dom.errorBox.textContent = "";
    return;
  }
  dom.errorBox.textContent = message;
  dom.errorBox.classList.remove("hide-div");
}

/**
 * Renderiza el grid de tarjetas 7" y devuelve un mapa releaseId -> elemento DOM
 * para que el Controlador pueda actualizar carátulas cuando lleguen de la API.
 */
export function renderCollectionGrid(records, resolveDetailsFn, onCardClick) {
  dom.grid.innerHTML = "";
  const cardElements = new Map();

  if (records.length === 0) {
    dom.grid.innerHTML = `
      <p class="no-results-msg">
        No 7" singles match your current filters. Try clearing the search or changing folder/decade.
      </p>
    `;
    return cardElements;
  }

  const fragment = document.createDocumentFragment();

  for (const record of records) {
    const clone = dom.cardTemplate.content.cloneNode(true);
    const card = clone.querySelector(".collection-card");
    const img = clone.querySelector("img");
    const folderBadge = clone.querySelector(".collection-badge-folder");
    const artistEl = clone.querySelector(".collection-card-artist");
    const titleEl = clone.querySelector(".collection-card-title");
    const metaEl = clone.querySelector(".collection-card-meta");
    const labelEl = clone.querySelector(".collection-card-label");

    card.dataset.releaseId = String(record.releaseId ?? "");

    const details = resolveDetailsFn(record);
    img.src = details.cover || FALLBACK_COVER;
    img.alt = `${record.artist} - ${record.title}`;
    img.onerror = () => {
      if (!img.src.includes("cover.jpg")) img.src = FALLBACK_COVER;
    };

    folderBadge.textContent = record.source === "wantlist" ? "WANTLIST" : "COLLECTION";
    folderBadge.classList.toggle("is-wantlist", record.source === "wantlist");

    artistEl.textContent = record.artist;
    titleEl.textContent = record.title;

    const yearText = record.released ?? "Year N/A";
    const statusText =
      record.source === "wantlist"
        ? "Wantlist"
        : record.mediaCondition
        ? shortenCondition(record.mediaCondition)
        : "Cond. N/A";
    metaEl.textContent = `${yearText} · ${statusText}`;
    labelEl.textContent = `${record.label} (${record.catalogNumber})`;

    const openHandler = () => onCardClick(record);
    card.addEventListener("click", openHandler);
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openHandler();
      }
    });

    fragment.appendChild(clone);
    if (record.releaseId) {
      cardElements.set(String(record.releaseId), card);
    }
  }

  dom.grid.appendChild(fragment);
  return cardElements;
}

/**
 * Actualiza visualmente una tarjeta concreta cuando llegan datos nuevos de Discogs.
 */
export function updateCardVisual(cardEl, { cover, isLoading, hasError }) {
  if (!cardEl) return;
  const img = cardEl.querySelector("img");
  const dot = cardEl.querySelector(".collection-loading-dot");

  if (dot) {
    dot.classList.toggle("hide-div", !isLoading);
  }
  if (cover && img && img.src !== cover) {
    img.src = cover;
  }
  if (hasError) {
    cardEl.classList.add("collection-card-api-error");
  }
}

/**
 * Abre el modal de detalle de un 7" con su portada, metadatos, tracklist y enlaces.
 */
export function openReleaseModal(record, details, callbacks) {
  const { onSaveFavorite, onRefreshRelease, isLoading } = callbacks;
  const favSaved = isFavorite(record.releaseId);

  const coverUrl = details.cover || FALLBACK_COVER;
  const yearLabel = record.released ?? "Unknown";
  const conditionLabel = record.mediaCondition ?? "Not specified";
  const isFallbackList = details.tracks.some((t) => t.isFallback);

  dom.modalBody.innerHTML = "";

  const wrapper = document.createElement("div");
  wrapper.className = "collection-modal-grid";

  // Columna izquierda: portada o reproductor YouTube embebido
  const mediaCol = document.createElement("div");
  mediaCol.className = "collection-modal-media";
  mediaCol.innerHTML = `
    <div class="collection-modal-cover" id="modalMediaContainer">
      <img src="${coverUrl}" alt="${escapeHtml(record.artist)} - ${escapeHtml(record.title)}" />
    </div>
    <div class="collection-modal-actions">
      <button type="button" class="btn-action-single" id="modalFavBtn" ${favSaved ? "disabled" : ""}>
        ${favSaved ? "Saved to Listen" : "Save to Playlist"}
      </button>
      <a href="./single.html#release_id=${record.releaseId}&format=7" class="btn-action-single">
        Full View
      </a>
      ${
        details.discogsUri
          ? `<a href="${details.discogsUri}" target="_blank" rel="noopener noreferrer" class="btn-action-single">Discogs</a>`
          : ""
      }
      <button type="button" class="btn-action-single" id="modalRefreshBtn">
        ${isLoading ? "Syncing..." : "Sync API"}
      </button>
    </div>
  `;

  // Columna derecha: datos base + tracklist + enlaces YouTube/Spotify
  const infoCol = document.createElement("div");
  infoCol.className = "collection-modal-info";

  const metaHtml = `
    <span class="collection-modal-kicker">
      Release #${record.releaseId ?? "N/A"} · ${record.source === "wantlist" ? "Wantlist" : "Collection"}
    </span>
    <h2 id="modalTitle" class="collection-modal-title">${escapeHtml(record.artist)} — ${escapeHtml(record.title)}</h2>
    <ul class="collection-meta-pills">
      <li><strong>Label:</strong> ${escapeHtml(record.label)}</li>
      <li><strong>Cat#:</strong> ${escapeHtml(record.catalogNumber)}</li>
      <li><strong>Released:</strong> ${escapeHtml(String(yearLabel))}</li>
      ${
        record.source === "wantlist"
          ? `<li><strong>List:</strong> Wantlist</li>`
          : `<li><strong>Media:</strong> ${escapeHtml(conditionLabel)}</li>`
      }
    </ul>
  `;
  infoCol.innerHTML = metaHtml;

  const trackHeader = document.createElement("div");
  trackHeader.className = "collection-tracklist-header";
  trackHeader.innerHTML = `
    <h3>Tracklist</h3>
    ${
      isLoading
        ? `<span class="collection-pill-note">Loading Discogs tracks...</span>`
        : isFallbackList
        ? `<span class="collection-pill-note">Fallback from Title (/)</span>`
        : `<span class="collection-pill-note is-ok">Discogs Verified</span>`
    }
  `;
  infoCol.appendChild(trackHeader);

  const trackUl = document.createElement("ul");
  trackUl.className = "collection-tracklist";

  details.tracks.forEach((track) => {
    const li = document.createElement("li");
    li.className = "collection-track-item";

    const left = document.createElement("div");
    left.className = "collection-track-main";
    const pos = track.position ? `<span class="track-pos">${escapeHtml(track.position)}</span>` : "";
    const dur = track.duration ? `<span class="track-dur">${escapeHtml(track.duration)}</span>` : "";
    left.innerHTML = `${pos}<span class="track-title">${escapeHtml(track.title)}</span>${dur}`;

    const right = document.createElement("div");
    right.className = "collection-track-links";

    const videoToPlay = track.directYouTubeUrl || details.fallbackReleaseVideo;
    const ytId = getYouTubeId(videoToPlay);

    if (ytId) {
      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "btn-track-play";
      playBtn.textContent = track.directYouTubeUrl ? "PLAY YT" : "YT VIDEO";
      playBtn.addEventListener("click", () => {
        const mediaBox = document.getElementById("modalMediaContainer");
        if (mediaBox) {
          mediaBox.innerHTML = `
            <iframe width="100%" height="340"
              src="https://www.youtube.com/embed/${ytId}?autoplay=1&controls=1"
              allow="autoplay; encrypted-media" allowfullscreen>
            </iframe>
          `;
        }
      });
      right.appendChild(playBtn);
    }

    const ytSearchLink = document.createElement("a");
    ytSearchLink.href = track.youtubeSearchUrl;
    ytSearchLink.target = "_blank";
    ytSearchLink.rel = "noopener noreferrer";
    ytSearchLink.className = "btn-track-ext btn-yt";
    ytSearchLink.textContent = "Search YT";
    right.appendChild(ytSearchLink);

    const spotifyLink = document.createElement("a");
    spotifyLink.href = track.spotifySearchUrl;
    spotifyLink.target = "_blank";
    spotifyLink.rel = "noopener noreferrer";
    spotifyLink.className = "btn-track-ext btn-sp";
    spotifyLink.textContent = "Spotify";
    right.appendChild(spotifyLink);

    li.append(left, right);
    trackUl.appendChild(li);
  });

  infoCol.appendChild(trackUl);
  wrapper.append(mediaCol, infoCol);
  dom.modalBody.appendChild(wrapper);

  // Eventos de botones del modal
  const favBtn = document.getElementById("modalFavBtn");
  favBtn?.addEventListener("click", () => {
    if (onSaveFavorite(record, details)) {
      favBtn.textContent = "Saved to Listen";
      favBtn.disabled = true;
    }
  });

  const refreshBtn = document.getElementById("modalRefreshBtn");
  refreshBtn?.addEventListener("click", () => onRefreshRelease(record));

  const modalImg = mediaCol.querySelector("img");
  if (modalImg) {
    modalImg.onerror = () => {
      if (!modalImg.src.includes("cover.jpg")) modalImg.src = FALLBACK_COVER;
    };
  }

  dom.modal.classList.remove("hide-div");
  document.body.style.overflow = "hidden";
}

export function closeReleaseModal() {
  dom.modal.classList.add("hide-div");
  dom.modalBody.innerHTML = "";
  document.body.style.overflow = "";
}

function shortenCondition(condition) {
  const match = condition.match(/\(([^)]+)\)/);
  return match ? match[1] : condition;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

