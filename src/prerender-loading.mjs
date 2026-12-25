import { translate } from "./i18n.mjs";

const root = document.documentElement;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let revealing = false;
let blocked = [];
let blockActive = false;
let frame = 0;
let revealTimer = 0;

export function blockDuringPrerenderLoad() {
  const overlay = document.querySelector(".prerender-loading");
  if (!overlay || blockActive) return;
  blockActive = true;
  blocked = [...document.body.children].filter(element => element !== overlay && !element.inert &&
    element.matches("header, main, nav, .accessibility, .skip-content"));
  for (const element of blocked) element.inert = true;
}

export function showPrerenderLoading(target, duration = 0, onComplete) {
  const overlay = document.querySelector(".prerender-loading");
  if (!overlay) {
    onComplete?.();
    return;
  }
  const bar = overlay.querySelector("[role=progressbar]");
  const arc = overlay.querySelector(".prerender-loading-arc");
  const value = overlay.querySelector(".prerender-loading-value");
  const status = overlay.querySelector(".prerender-loading-status");
  if (!bar || !arc || !value) {
    onComplete?.();
    return;
  }
  const rawShown = bar.getAttribute("aria-valuenow");
  const parsedShown = rawShown === null ? 0 : Number(rawShown);
  let shown = null;
  let lastAnnounced = null;
  const current = Number.isFinite(parsedShown) ? Math.min(100, Math.max(0, parsedShown)) : 0;
  const requestedTarget = Number(target);
  const end = Number.isFinite(requestedTarget) ? Math.min(100, Math.max(0, requestedTarget)) : 0;
  const start = overlay.hidden ? 0 : current;
  overlay.hidden = false;
  root.dataset.prerenderLoading = "";
  cancelAnimationFrame(frame);
  frame = 0;

  function paint(percent) {
    const safePercent = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
    arc.style.strokeDashoffset = 100 - safePercent;
    const rounded = Math.floor(safePercent);
    if (shown === rounded) return;
    shown = rounded;
    bar.setAttribute("aria-valuenow", rounded);
    value.textContent = rounded + "%";
    if (status && (rounded === 0 || rounded === 100 || lastAnnounced === null || rounded - lastAnnounced >= 10)) {
      status.textContent = `${translate(root.lang, "Cargando la versión prerenderizada")}: ${rounded}%`;
      lastAnnounced = rounded;
    }
  }

  paint(start);
  if (!Number.isFinite(duration) || duration <= 0 || reducedMotion.matches || start >= end) {
    paint(Math.max(start, end));
    onComplete?.();
    return;
  }
  let startedAt;
  function advance(now) {
    startedAt ??= now;
    const fraction = Math.min(1, (now - startedAt) / duration);
    paint(start + (end - start) * fraction);
    if (fraction < 1) frame = requestAnimationFrame(advance);
    else {
      frame = 0;
      onComplete?.();
    }
  }
  frame = requestAnimationFrame(advance);
}

export function cancelPrerenderLoading() {
  cancelAnimationFrame(frame);
  frame = 0;
  clearTimeout(revealTimer);
  revealTimer = 0;
  revealing = false;
  root.removeAttribute("data-prerender-loading");
  const overlay = document.querySelector(".prerender-loading");
  if (overlay) overlay.hidden = true;
  for (const element of blocked) element.inert = false;
  blocked = [];
  blockActive = false;
}

export function revealPrerender() {
  if (revealing || !root.hasAttribute("data-prerender-loading")) return;
  revealing = true;
  showPrerenderLoading(100, 560, () => {
    revealTimer = setTimeout(() => {
      revealTimer = 0;
      root.removeAttribute("data-prerender-loading");
      for (const element of blocked) element.inert = false;
      blocked = [];
      blockActive = false;
      revealing = false;
      const url = new URL(location.href);
      url.searchParams.delete("carga");
      try { history.replaceState(history.state, "", url); } catch { /* Optional URL cleanup. */ }
    }, reducedMotion.matches ? 0 : 150);
  });
}
