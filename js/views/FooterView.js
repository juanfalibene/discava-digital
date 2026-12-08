/**
 * FooterView.js
 * Responsabilidad: Generar el footer común para todas las páginas.
 */

export function initFooter() {
  const footerContainer = document.querySelector('footer');

  if (!footerContainer) return;

  footerContainer.innerHTML = `
    <div class="footer-content">
      
      <div class="footer-links">
        <small>Check out my
          <a href="https://www.discogs.com/wantlist?user=juanignaciofalibene" target="_blank" class="wantlist-link">Discogs Wantlist</a>
        </small>
        <span class="footer-separator">|</span>
        <small>
          <a href="./faqs.html">FAQs</a>
        </small>
        <span class="footer-separator">|</span>
        <small>
          <a href="./cookies.html">Cookie Policy</a>
        </small>
        <span class="footer-separator">|</span>
        <small>
          <a href="https://github.com/juanfalibene/discava-digital" target="_blank">GitHub</a>
        </small>
      </div>
      <small>© 2023 Discava! @ SEPE 11-23</small>
    </div>
  `;

  trackVisitSilently();
}

function trackVisitSilently() {
  try {
    if (sessionStorage.getItem('discava_visit_logged')) return;
    sessionStorage.setItem('discava_visit_logged', '1');

    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: 'discava_visit',
      page: window.location.pathname,
      referrer: document.referrer || 'direct',
    });

    // Solo envía al endpoint PHP cuando no estamos en localhost estático
    if (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      fetch('./counter.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          page: window.location.pathname,
          referrer: document.referrer || '',
        }),
        keepalive: true,
      }).catch(() => {});
    }
  } catch (_) {
    // Silencioso si sessionStorage o fetch están bloqueados
  }
}
