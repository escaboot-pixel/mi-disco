'use strict';

(function () {
  const { $, api, toast } = window.MIDISCO;

  const errorEl = $('#formError');
  function showError(message) {
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.hidden = false;
  }
  function clearError() {
    if (errorEl) errorEl.hidden = true;
  }

  function setLoading(btn, loading, loadingText = 'Procesando...') {
    if (!btn) return;
    if (loading) {
      btn.dataset.original = btn.textContent;
      btn.textContent = loadingText;
      btn.disabled = true;
    } else {
      btn.textContent = btn.dataset.original || btn.textContent;
      btn.disabled = false;
    }
  }

  /* ------------------------------- LOGIN ------------------------------- */
  const loginForm = $('#loginForm');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      const email = loginForm.elements.email.value.trim();
      const password = loginForm.elements.password.value;
      if (!email || !password) return showError('Completa tu correo y contraseña.');
      const btn = loginForm.querySelector('[type="submit"]');
      setLoading(btn, true, 'Ingresando...');
      try {
        const data = await api('/api/login', { method: 'POST', body: { email, password } });
        window.location.href = data.redirect || '/panel';
      } catch (err) {
        showError(err.message);
        setLoading(btn, false);
      }
    });
  }

  /* ----------------------------- REGISTRO ------------------------------ */
  const registerForm = $('#registerForm');
  if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      const name = registerForm.elements.name.value.trim();
      const email = registerForm.elements.email.value.trim();
      const password = registerForm.elements.password.value;
      const dni = registerForm.elements.dni.value.trim();
      if (name.length < 2) return showError('Ingresa tu nombre completo.');
      if (!email) return showError('Ingresa tu correo electrónico.');
      if (password.length < 8) return showError('La contraseña debe tener al menos 8 caracteres.');
      if (dni && !/^\d{8}$/.test(dni)) return showError('El DNI debe tener 8 dígitos.');
      const btn = registerForm.querySelector('[type="submit"]');
      setLoading(btn, true, 'Creando cuenta...');
      try {
        await api('/api/register', { method: 'POST', body: { name, email, password, dni } });
        const plan = new URLSearchParams(window.location.search).get('plan');
        window.location.href = '/panel' + (plan ? `?upgrade=${encodeURIComponent(plan)}` : '');
      } catch (err) {
        showError(err.message);
        setLoading(btn, false);
      }
    });
  }

  /* --------------------------- RECUPERAR ------------------------------ */
  const forgotForm = $('#forgotForm');
  if (forgotForm) {
    forgotForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      const email = forgotForm.elements.email.value.trim();
      if (!email) return showError('Ingresa tu correo electrónico.');
      const btn = forgotForm.querySelector('[type="submit"]');
      setLoading(btn, true, 'Generando enlace...');
      try {
        const data = await api('/api/forgot', { method: 'POST', body: { email } });
        forgotForm.hidden = true;
        $('#forgotSuccess').hidden = false;
        $('#forgotMessage').textContent = data.message;
        if (data.devLink) {
          $('#devLinkBox').hidden = false;
          $('#devLink').href = data.devLink;
        }
      } catch (err) {
        showError(err.message);
        setLoading(btn, false);
      }
    });
  }

  /* ----------------------------- RESET -------------------------------- */
  const resetForm = $('#resetForm');
  if (resetForm) {
    const token = new URLSearchParams(window.location.search).get('token') || '';
    if (!token) {
      showError('El enlace no es válido. Solicita uno nuevo desde “Recuperar contraseña”.');
      resetForm.querySelector('[type="submit"]').disabled = true;
    }
    resetForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      const password = resetForm.elements.password.value;
      const confirm = resetForm.elements.confirm.value;
      if (password.length < 8) return showError('La contraseña debe tener al menos 8 caracteres.');
      if (password !== confirm) return showError('Las contraseñas no coinciden.');
      const btn = resetForm.querySelector('[type="submit"]');
      setLoading(btn, true, 'Guardando...');
      try {
        await api('/api/reset', { method: 'POST', body: { token, password } });
        toast('Contraseña actualizada. Ya puedes iniciar sesión.', 'success', 5000);
        setTimeout(() => {
          window.location.href = '/login';
        }, 1300);
      } catch (err) {
        showError(err.message);
        setLoading(btn, false);
      }
    });
  }
})();
