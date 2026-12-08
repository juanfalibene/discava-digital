// =============================================================================
// CONTROLADOR: CollectionController.js
// Responsabilidad: Coordinar la carga del JSON de 7", filtros, caché + rate limit
// de Discogs, observación de tarjetas visibles y modal de detalle.
// =============================================================================

import {
  loadCollection,
  getUniqueConditions,
  filterAndSortCollection,
  resolveReleaseDetails,
} from "../models/CollectionModel.js";
import {
  enqueueReleaseFetch,
  clearReleaseCache,
  getCacheCount,
  getCachedRelease,
} from "../utils/DiscogsCache.js";
import { saveToFavorites } from "../models/SingleModel.js";
import { addListenLinkToNavbar } from "../views/NavView.js";
import { initHeaderScroll } from "../views/SearchView.js";
import {
  dom,
  populateConditionOptions,
  updateStatusBar,
  showError,
  renderCollectionGrid,
  updateCardVisual,
  openReleaseModal,
  closeReleaseModal,
} from "../views/CollectionView.js";

const state = {
  allRecords: [],
  filteredRecords: [],
  cardElements: new Map(),
  filters: {
    source: "all",
    decade: "all",
    condition: "all",
    query: "",
    sort: "year-desc",
  },
  activeModalReleaseId: null,
};

let cardObserver = null;
let searchDebounceTimer = null;

export async function init() {
  initHeaderScroll();
  bindEvents();

  try {
    state.allRecords = await loadCollection();
    const conditions = getUniqueConditions(state.allRecords);
    populateConditionOptions(conditions);
    applyFiltersAndRender();
  } catch (error) {
    console.error("[CollectionController] Error cargando colección:", error);
    showError("Could not load the 7\" collection JSON. Please try reloading the page.");
    updateStatusBar(0, 0, 0);
  }
}

function bindEvents() {
  dom.folderPills.forEach((pill) => {
    pill.addEventListener("click", () => {
      dom.folderPills.forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      state.filters.source = pill.dataset.source || "all";
      applyFiltersAndRender();
    });
  });

  dom.decadeSelect.addEventListener("change", (e) => {
    state.filters.decade = e.target.value;
    applyFiltersAndRender();
  });

  dom.conditionSelect.addEventListener("change", (e) => {
    state.filters.condition = e.target.value;
    applyFiltersAndRender();
  });

  dom.sortSelect.addEventListener("change", (e) => {
    state.filters.sort = e.target.value;
    applyFiltersAndRender();
  });

  dom.searchInput.addEventListener("input", (e) => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      state.filters.query = e.target.value;
      applyFiltersAndRender();
    }, 180);
  });

  dom.refreshCacheBtn.addEventListener("click", () => {
    clearReleaseCache();
    applyFiltersAndRender();
  });

  dom.modalCloseBtn.addEventListener("click", handleCloseModal);
  dom.modalBackdrop.addEventListener("click", handleCloseModal);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.activeModalReleaseId !== null) {
      handleCloseModal();
    }
  });
}

function applyFiltersAndRender() {
  state.filteredRecords = filterAndSortCollection(state.allRecords, state.filters);
  state.cardElements = renderCollectionGrid(
    state.filteredRecords,
    (record) => resolveReleaseDetails(record),
    handleCardClick
  );

  updateStatusBar(
    state.filteredRecords.length,
    state.allRecords.length,
    getCacheCount()
  );

  observeVisibleCards();
}

function observeVisibleCards() {
  if (cardObserver) {
    cardObserver.disconnect();
  }

  if (!("IntersectionObserver" in window)) return;

  cardObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const card = entry.target;
        const releaseId = card.dataset.releaseId;
        cardObserver.unobserve(card);

        if (!releaseId || getCachedRelease(releaseId)) return;
        enrichCardInBackground(releaseId, card);
      });
    },
    { rootMargin: "200px 0px" }
  );

  state.cardElements.forEach((card) => {
    const releaseId = card.dataset.releaseId;
    if (releaseId && !getCachedRelease(releaseId)) {
      cardObserver.observe(card);
    }
  });
}

async function enrichCardInBackground(releaseId, cardEl) {
  updateCardVisual(cardEl, { isLoading: true });
  try {
    const data = await enqueueReleaseFetch(releaseId);
    updateCardVisual(cardEl, { cover: data?.cover, isLoading: false });
    updateStatusBar(
      state.filteredRecords.length,
      state.allRecords.length,
      getCacheCount()
    );
  } catch (error) {
    console.warn(`[CollectionController] No se pudo enriquecer release ${releaseId}:`, error);
    updateCardVisual(cardEl, { isLoading: false, hasError: true });
  }
}

async function handleCardClick(record, forceRefresh = false) {
  state.activeModalReleaseId = record.releaseId;
  const cached = forceRefresh ? null : getCachedRelease(record.releaseId);
  const initialDetails = resolveReleaseDetails(record, cached);

  openReleaseModal(record, initialDetails, {
    isLoading: !cached && Boolean(record.releaseId),
    onSaveFavorite: handleSaveFavorite,
    onRefreshRelease: (rec) => handleCardClick(rec, true),
  });

  if (record.releaseId && (!cached || forceRefresh)) {
    try {
      const apiData = await enqueueReleaseFetch(record.releaseId, {
        priority: true,
        forceRefresh,
      });

      // Solo re-renderizar si el usuario sigue viendo este mismo disco en el modal
      if (state.activeModalReleaseId === record.releaseId) {
        const updatedDetails = resolveReleaseDetails(record, apiData);
        openReleaseModal(record, updatedDetails, {
          isLoading: false,
          onSaveFavorite: handleSaveFavorite,
          onRefreshRelease: (rec) => handleCardClick(rec, true),
        });
      }

      const cardEl = state.cardElements.get(String(record.releaseId));
      updateCardVisual(cardEl, { cover: apiData?.cover, isLoading: false });
      updateStatusBar(
        state.filteredRecords.length,
        state.allRecords.length,
        getCacheCount()
      );
    } catch (error) {
      console.warn(`[CollectionController] Error cargando detalle ${record.releaseId}:`, error);
      if (state.activeModalReleaseId === record.releaseId) {
        openReleaseModal(record, initialDetails, {
          isLoading: false,
          onSaveFavorite: handleSaveFavorite,
          onRefreshRelease: (rec) => handleCardClick(rec, true),
        });
      }
    }
  }
}

function handleCloseModal() {
  state.activeModalReleaseId = null;
  closeReleaseModal();
}

function handleSaveFavorite(record, details) {
  const payload = {
    id: record.releaseId,
    title: record.title,
    artists: [{ name: record.artist }],
    images: details.cover ? [{ uri: details.cover }] : [],
    videos: details.videos ?? [],
  };

  const saved = saveToFavorites(payload);
  if (saved) {
    addListenLinkToNavbar();
  }
  return saved;
}

