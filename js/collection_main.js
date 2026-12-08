// =============================================================================
// ENTRY POINT: collection_main.js
// Responsabilidad: Arrancar la vista de colección de 7 pulgadas.
// =============================================================================

import { init } from "./controllers/CollectionController.js";
import { addListenLinkToNavbar } from "./views/NavView.js";
import { initCookieBanner } from "./utils/CookieBanner.js";
import { initFooter } from "./views/FooterView.js";

document.addEventListener("DOMContentLoaded", function () {
  init();
  addListenLinkToNavbar();
  initCookieBanner();
  initFooter();
});

