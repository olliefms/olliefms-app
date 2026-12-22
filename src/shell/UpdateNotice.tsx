import { useRegisterSW } from "virtual:pwa-register/react";

const HOUR = 60 * 60 * 1000;

/** Offers a new version once it has been fetched. It never reloads by itself, so nothing typed is lost. */
export function UpdateNotice() {
  const {
    needRefresh: [ready, setReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (registration) setInterval(() => navigator.onLine && registration.update().catch(() => {}), HOUR);
    },
  });
  if (!ready) return null;
  return (
    <div className="banner floating" role="status">
      <span>A new version of the app is ready.</span>
      <button type="button" className="button" onClick={() => updateServiceWorker(true)}>
        Reload
      </button>
      <button type="button" className="button quiet" onClick={() => setReady(false)}>
        Later
      </button>
    </div>
  );
}
