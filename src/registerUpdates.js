export function registerUpdates() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const register = async () => {
    try {
      const base = import.meta.env.BASE_URL;
      const registration = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base, updateViaCache: 'none' });
      const announce = () => {
        if (registration.waiting)
          window.dispatchEvent(new CustomEvent('city-update', { detail: registration.waiting }));
      };
      announce();
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        installing?.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) announce();
        });
      });
      const check = () => { if (!document.hidden) registration.update().then(announce).catch(() => {}); };
      check();
      const timer = setInterval(check, 30000);
      document.addEventListener('visibilitychange', check);
      window.addEventListener('focus', check);
      window.addEventListener('pageshow', check);
    } catch (error) {
      console.error('PWA registration failed', error);
    }
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
