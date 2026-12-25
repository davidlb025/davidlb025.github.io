import { blockDuringPrerenderLoad, cancelPrerenderLoading, showPrerenderLoading } from "./prerender-loading.mjs";

const fallbackKey = "portfolio-dlb-prerender";
let redirectPending = false;

export function wantsLiveScene() {
  return new URLSearchParams(location.search).get("animacion") === "3d";
}

export function prefersPrerender() {
  try { return sessionStorage.getItem(fallbackKey) === "1"; } catch { return false; }
}

export function openPrerender({ progress = 0, phase = "", onCancel } = {}) {
  if (redirectPending) return;
  redirectPending = true;
  try { sessionStorage.setItem(fallbackKey, "1"); } catch { /* Optional persistence. */ }
  const url = new URL("./prerender.html", location.href);
  url.search = location.search;
  url.searchParams.delete("animacion");
  url.searchParams.set("carga", "1");
  if (progress > 0 && progress < 1) url.searchParams.set("progreso", progress.toFixed(3));
  if (phase) url.searchParams.set("fase", phase);
  url.hash = location.hash;

  let redirectTimer = 0;
  let recoveryTimer = 0;
  function cancelTransition() {
    if (!redirectPending) return;
    redirectPending = false;
    clearTimeout(redirectTimer);
    clearTimeout(recoveryTimer);
    window.removeEventListener("pagehide", handlePageHide);
    window.removeEventListener("pageshow", handlePageShow);
    window.removeEventListener("popstate", cancelTransition);
    cancelPrerenderLoading();
    try { sessionStorage.removeItem(fallbackKey); } catch { /* Optional persistence. */ }
    onCancel?.();
  }
  function handlePageHide() {
    clearTimeout(redirectTimer);
    redirectTimer = 0;
    clearTimeout(recoveryTimer);
    recoveryTimer = 0;
  }
  function handlePageShow(event) {
    if (event.persisted) cancelTransition();
  }

  window.addEventListener("pagehide", handlePageHide, { once: true });
  window.addEventListener("pageshow", handlePageShow);
  window.addEventListener("popstate", cancelTransition);
  showPrerenderLoading(0);
  blockDuringPrerenderLoad();
  showPrerenderLoading(25, 300);
  redirectTimer = setTimeout(() => {
    redirectTimer = 0;
    try {
      location.replace(url.href);
      recoveryTimer = setTimeout(cancelTransition, 2200);
    } catch {
      cancelTransition();
    }
  }, 360);
}

export function createFrameMonitor() {
  const warmup = 450;
  const windowDuration = 900;
  const minimumFps = 27;
  let start;
  let windowStart;
  let frames;
  let slowWindows;

  function reset() {
    start = windowStart = undefined;
    frames = slowWindows = 0;
  }

  function isSlow(now) {
    start ??= now;
    if (now - start < warmup) return false;
    if (windowStart === undefined) {
      windowStart = now;
      frames = 0;
      return false;
    }
    const elapsed = now - windowStart;
    frames++;
    if (elapsed < windowDuration) return false;
    slowWindows = frames * 1000 / elapsed < minimumFps ? slowWindows + 1 : 0;
    windowStart = now;
    frames = 0;
    return slowWindows >= 2;
  }

  reset();
  return { reset, isSlow };
}
