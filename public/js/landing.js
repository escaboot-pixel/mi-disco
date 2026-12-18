'use strict';

(function () {
  const { $, $$, getMe, openPaymentModal, toast } = window.MIDISCO;

  /* Menú móvil */
  const header = $('#siteHeader');
  const navToggle = $('#navToggle');
  navToggle?.addEventListener('click', () => {
    const open = header.classList.toggle('menu-open');
    navToggle.setAttribute('aria-expanded', String(open));
    navToggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
  });
  $$('#siteNav a').forEach((a) =>
    a.addEventListener('click', () => {
      header.classList.remove('menu-open');
      navToggle?.setAttribute('aria-expanded', 'false');
    })
  );

  /* Sombra del header al hacer scroll */
  const onScroll = () => header?.classList.toggle('is-scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* Estado de sesión en el header */
  getMe()
    .then((me) => {
      if (!me) return;
      for (const id of ['loginBtn', 'registerBtn', 'navLoginBtn', 'navRegisterBtn']) {
        $(`#${id}`)?.classList.add('hidden');
      }
      for (const id of ['panelBtn', 'navPanelBtn']) {
        $(`#${id}`)?.classList.remove('hidden');
      }
    })
    .catch(() => {});

  /* Botones de planes */
  $$('.js-choose-plan').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const planId = btn.dataset.plan;
      try {
        const me = await getMe();
        if (!me) {
          window.location.href = `/registro?plan=${encodeURIComponent(planId)}`;
          return;
        }
        await openPaymentModal(planId);
      } catch (err) {
        toast(err.message || 'No se pudo abrir el plan.', 'error');
      }
    });
  });
})();
