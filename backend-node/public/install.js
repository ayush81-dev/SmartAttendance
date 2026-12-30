// The local server is required for every read and write, even in an installed window.
const install = document.getElementById('install');
if ('serviceWorker' in navigator && window.isSecureContext) {
  let invitation;
  function clearInvitation() {
    invitation = null;
    install.hidden = true;
  }
  window.addEventListener('beforeinstallprompt', event => {
    if (matchMedia('(display-mode: standalone)').matches) return;
    event.preventDefault();
    invitation = event;
    install.hidden = false;
  });
  install.addEventListener('click', async () => {
    const prompt = invitation;
    clearInvitation();
    try {
      await prompt.prompt();
    } catch {
      document.getElementById('install-help').hidden = false;
    }
  });
  window.addEventListener('appinstalled', clearInvitation);
  navigator.serviceWorker.register('/sw.js').catch(() => {
    console.warn('Standalone recovery screen unavailable. The register still works in this browser.');
  });
}
