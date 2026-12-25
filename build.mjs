import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { localizeMarkup, translateOutput } from "./src/i18n.mjs";

const require = createRequire(import.meta.url);
const { build, transform } = require(process.env.PORTFOLIO_ESBUILD || "esbuild");
const load = (path, encoding) => readFile(new URL(path, import.meta.url), encoding);

const [template, stylesheet, portfolioStyles, accessibilityStyles, consoleMarkup, consoleStyles, displayFont, bodyFont, favicon, ...licenses] = await Promise.all([
  load("./src/page.html", "utf8"),
  load("./src/style.css", "utf8"),
  load("./src/portfolio.css", "utf8"),
  load("./src/accessibility.css", "utf8"),
  load("./src/console.html", "utf8"),
  load("./src/console.css", "utf8"),
  load("./src/assets/display.woff2"),
  load("./src/assets/body.woff2"),
  load("./src/assets/favicon.svg", "utf8"),
  load("./src/assets/spacegrotesk-OFL.txt", "utf8"),
  load("./src/assets/dmsans-OFL.txt", "utf8"),
  load("./src/vendor/THREE-LICENSE.txt", "utf8"),
]);

async function bundle(entry) {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
    bundle: true,
    write: false,
    format: "iife",
    minify: true,
    legalComments: "inline",
    target: "es2022",
  });
  return outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
}

const [scene, prerender, contrast, consoleScript, { code: css }, { code: cliCSS }] = await Promise.all([
  bundle("./src/main.mjs"),
  bundle("./src/prerender.mjs"),
  bundle("./src/contrast.mjs"),
  bundle("./src/console-page.mjs"),
  transform([stylesheet, portfolioStyles, accessibilityStyles].join("\n"), { loader: "css", minify: true }),
  transform(consoleStyles, { loader: "css", minify: true }),
]);

const styles = css
  .replace("DISPLAY_FONT", "data:font/woff2;base64," + displayFont.toString("base64"))
  .replace("BODY_FONT", "data:font/woff2;base64," + bodyFont.toString("base64"));
const contrastBanner = '<header class="contrast-banner"><span>Alto contraste</span><a href="./index.html" data-keep-section>Volver a la versión estándar</a></header>';
const consoleNavigation = `
@media (prefers-reduced-motion: no-preference) and (forced-colors: none) {
  @view-transition { navigation: auto; }
}`;
const loadingOverlay = `<div class="prerender-loading" hidden>
    <div class="prerender-loading-ring" role="progressbar" aria-label="Cargando la versión prerenderizada" aria-valuemin="0" aria-valuemax="100" aria-valuenow="25">
      <svg viewBox="0 0 90 90" aria-hidden="true" focusable="false">
        <circle class="prerender-loading-track" cx="45" cy="45" r="43.5"/>
        <circle class="prerender-loading-arc" cx="45" cy="45" r="43.5" pathLength="100" transform="rotate(-90 45 45)"/>
      </svg>
      <span class="prerender-loading-value" aria-hidden="true">25%</span>
    </div>
    <span class="prerender-loading-status" role="status" aria-live="polite" aria-atomic="true"><span class="prerender-loading-status-label">Cargando la versión prerenderizada</span>: 25%</span>
  </div>`;
const loadingOnArrival = `<script>
if (new URLSearchParams(location.search).get("carga") === "1") {
  const overlay = document.querySelector(".prerender-loading");
  if (overlay) overlay.hidden = false;
  document.documentElement.dataset.prerenderLoading = "";
}
</script>`;
const firstPaint = `<style>html[data-boot] body{opacity:0}</style><script>
(() => {
  const root = document.documentElement;
  try {
    if (localStorage.getItem("portfolio-dlb-tema") === "dia") root.dataset.theme = "dia";
  } catch {}
  root.dataset.boot = "";
  // Fail open if the inline application fails to initialize.
  window.addEventListener("load", () => setTimeout(() => root.removeAttribute("data-boot"), 8000), { once: true });
})();
</script>`;

const reducedMotionRedirect = `<script>
(() => {
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  function redirect() {
    if (!preference.matches) return;
    const url = new URL("./prerender.html", location.href);
    url.search = location.search;
    url.searchParams.delete("animacion");
    url.hash = location.hash;
    location.replace(url.href);
  }
  preference.addEventListener("change", redirect);
  redirect();
})();
</script>`;

function replaceExactlyOnce(source, marker, replacement, label = marker) {
  const index = source.indexOf(marker);
  if (index < 0 || source.indexOf(marker, index + marker.length) !== -1) {
    throw new Error(`Expected exactly one ${label} marker in src/page.html.`);
  }
  return source.slice(0, index) + replacement + source.slice(index + marker.length);
}

function replaceMatchExactlyOnce(source, pattern, replacement, label) {
  const flags = pattern.flags.replaceAll("g", "");
  const count = [...source.matchAll(new RegExp(pattern.source, flags + "g"))].length;
  if (count !== 1) throw new Error(`Expected exactly one ${label} marker in src/page.html.`);
  return source.replace(pattern, replacement);
}

function replaceMarkerPair(source, startMarker, endMarker, replacement, label) {
  if (source.split(startMarker).length !== 2 || source.split(endMarker).length !== 2) {
    throw new Error(`Expected exactly one ${label} marker pair in src/page.html.`);
  }
  const start = source.indexOf(startMarker);
  const contentStart = start + startMarker.length;
  const end = source.indexOf(endMarker, contentStart);
  if (end < contentStart) throw new Error(`Invalid ${label} marker order in src/page.html.`);
  const content = replacement === null ? source.slice(contentStart, end) : replacement;
  return source.slice(0, start) + content + source.slice(end + endMarker.length);
}

function makeVisualPage({ highContrast = false, recorded = false } = {}) {
  const initialTemplate = !highContrast
    ? template.replace("</head>", `${firstPaint}${recorded ? "" : reducedMotionRedirect}\n</head>`)
    : template;
  let source = replaceExactlyOnce(initialTemplate, "<!-- PAGE_TITLE_SUFFIX -->",
    highContrast ? " · Alto contraste" : recorded ? " · Versión prerenderizada" : "", "page title");
  if (highContrast) {
    source = replaceExactlyOnce(source, ' data-theme="noche"', " data-high-contrast", "high-contrast theme");
    source = replaceExactlyOnce(source, 'content="#080e28"', 'content="#000000"', "high-contrast theme color");
    source = replaceMatchExactlyOnce(source, /<!-- console-launch:start -->[\s\S]*?<!-- console-launch:end -->/, "", "console launcher");
  }
  if (recorded) {
    source = replaceExactlyOnce(source, ' data-theme="noche"', ' data-theme="noche" data-prerender', "prerender theme");
    source = replaceMarkerPair(source, "<!-- PRERENDER_ORB_TARGET_START -->", "<!-- PRERENDER_ORB_TARGET_END -->", "", "orb target");
  } else {
    source = replaceMarkerPair(source, "<!-- PRERENDER_ORB_TARGET_START -->", "<!-- PRERENDER_ORB_TARGET_END -->", null, "orb target");
  }
  source = replaceExactlyOnce(source, "<!-- SCENE_RENDERER -->", recorded ? `<img class="prerender-still" data-media="./media/prerender/" alt="">
      <video class="prerender-background" muted playsinline loop preload="none" aria-hidden="true" disablepictureinpicture hidden></video>
      <video class="prerender-video" muted playsinline preload="auto" aria-hidden="true" disablepictureinpicture hidden></video>` :
    '<canvas class="world" aria-hidden="true"></canvas>', "scene renderer");
  source = replaceExactlyOnce(source, "<!-- LOADING_OVERLAY -->", highContrast ? "" : `${loadingOverlay}${recorded ? loadingOnArrival : ""}`, "loading overlay");
  const applicableLicenses = highContrast || recorded ? licenses.slice(0, 2) : licenses;
  source = source.replace(/<!-- (?:visual-only:(?:start|end)|console-launch:(?:start|end)|TEXT-NAVIGATION|TEXT-AND) -->/g, "");
  source = replaceExactlyOnce(source, "<!-- CONTRAST-BANNER -->", highContrast ? contrastBanner : "", "contrast banner");
  source = replaceExactlyOnce(source, "ACCESSIBILITY_VIEW_URL", highContrast ? "./index.html" : "./contraste.html", "accessibility URL");
  source = replaceExactlyOnce(source, "ACCESSIBILITY_VIEW_NAME", highContrast ? "Versión estándar" : "Versión de alto contraste", "accessibility name");
  source = replaceExactlyOnce(source, "ACCESSIBILITY_VIEW_LABEL", highContrast ? "Estándar" : "Alto contraste", "accessibility label");
  source = replaceExactlyOnce(source, "PRERENDER_VIEW_URL", recorded ? "./index.html?animacion=3d" : "./prerender.html", "prerender URL");
  source = replaceExactlyOnce(source, "PRERENDER_VIEW_NAME", recorded ? "Versión 3D en tiempo real" : "Versión prerenderizada", "prerender name");
  source = replaceExactlyOnce(source, "PRERENDER_VIEW_LABEL", recorded ? "3D en tiempo real" : "Versión prerenderizada", "prerender label");
  source = replaceExactlyOnce(source, "/* STYLES */", highContrast ? styles : styles + consoleNavigation, "styles");
  source = replaceExactlyOnce(source, "/* SCENE */", highContrast ? contrast : recorded ? prerender : scene, "scene script");
  source = replaceExactlyOnce(source, "</head>", "<!--\n" + applicableLicenses.map(license => license.trim()).join("\n\n") + "\n-->\n</head>", "head end");
  if (/<!-- (?:visual-only:|console-launch:)|ACCESSIBILITY_VIEW_|PRERENDER_VIEW_|\/\* (?:STYLES|SCENE) \*\//.test(source)) {
    throw new Error("Quedaron marcadores de plantilla sin procesar en una página visual.");
  }
  return source;
}

const textNavigation = '<header><p><a href="./index.html">Abrir la versión animada</a> · <a href="./prerender.html">Versión prerenderizada</a> · <a href="./contraste.html">Versión de alto contraste</a></p></header>';
const textAnd = `<section aria-labelledby="text-and-title">
  <h4 id="text-and-title">Cómo funciona la puerta AND</h4>
  <p>La salida Y vale 1 cuando A y B valen 1. En los demás casos vale 0.</p>
  <table>
    <caption>Tabla de verdad de la puerta AND</caption>
    <thead>
      <tr><th scope="col">Entrada A</th><th scope="col">Entrada B</th><th scope="col">Salida Y</th></tr>
    </thead>
    <tbody>
      <tr><td>0</td><td>0</td><td>0</td></tr>
      <tr><td>0</td><td>1</td><td>0</td></tr>
      <tr><td>1</td><td>0</td><td>0</td></tr>
      <tr><td>1</td><td>1</td><td>1</td></tr>
    </tbody>
  </table>
</section>`;

function makeTextPage(source) {
  let text = source.replace(/(?:^[\t ]*)?<!-- visual-only:start -->[\s\S]*?<!-- visual-only:end -->(?:[\t ]*\r?\n)?/gm, "");
  if (text.includes("<!-- visual-only:") || !text.includes("<!-- TEXT-NAVIGATION -->") || !text.includes("<!-- TEXT-AND -->")) {
    throw new Error("Revisa los marcadores visual-only, TEXT-NAVIGATION y TEXT-AND en src/page.html.");
  }
  text = replaceExactlyOnce(text, "<!-- PAGE_TITLE_SUFFIX -->", " · Versión de solo texto", "text page title");
  text = replaceExactlyOnce(text, "<!-- LOADING_OVERLAY -->", "", "text page loading overlay");
  text = text
    .replace(/<(style|script|svg|canvas)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(span|div)\b[^>]*\baria-hidden="true"[^>]*>[^<]*<\/\1>/gi, "")
    .replace(/^[\t ]*<meta name="theme-color"[^>]*>\r?\n/m, "");
  text = replaceExactlyOnce(text, ' data-theme="noche"', "", "text page theme");
  text = replaceExactlyOnce(text, "<!-- TEXT-NAVIGATION -->", textNavigation, "text navigation");
  return replaceMatchExactlyOnce(text, /^([\t ]*)<!-- TEXT-AND -->/m,
    (_, indent) => indent + textAnd.replaceAll("\n", "\n" + indent), "TEXT-AND");
}

const textPage = makeTextPage(template);
const consoleSource = textPage.slice(textPage.indexOf("<main>"), textPage.lastIndexOf("</body>")).trim();
const consolePage = `<!doctype html>
<html lang="es" class="console-page">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <link rel="icon" type="image/svg+xml" href="./favicon.svg">
  <title>David López Borrego · Consola</title>
  <style>${cliCSS}${consoleNavigation}</style>
</head>
<body>
  <main class="console-surface console-standalone" aria-labelledby="console-title" hidden>
${consoleMarkup}
  </main>
  <noscript><p>Activa JavaScript para usar la consola. <a href="./texto.html">Abrir la versión de solo texto</a></p></noscript>
  <template id="console-source">${consoleSource}</template>
  <script>${consoleScript}</script>
</body>
</html>`;

const outputs = [
  ["index.html", makeVisualPage()],
  ["prerender.html", makeVisualPage({ recorded: true })],
  ["contraste.html", makeVisualPage({ highContrast: true })],
  ["texto.html", textPage],
  ["consola.html", consolePage],
];

function languageNav(locale, page) {
  const root = locale === "es" ? "./" : "../";
  const links = [
    ["es", "Español", root + page],
    ["ca", "Català", root + "ca/" + page],
    ["en", "English", root + "en/" + page],
  ];
  const label = { es: "Idioma", ca: "Idioma", en: "Language" }[locale];
  return `<nav class="language-switcher" aria-label="${label}">${links.map(([code, name, href]) =>
    `<a lang="${code}" hreflang="${code}" href="${href}"${code === locale ? ' aria-current="page"' : ""} data-keep-section aria-label="${name}" title="${name}">${["index.html", "prerender.html"].includes(page) ? code.toUpperCase() : name}</a>`).join("")}</nav>`;
}

const keepLanguageSection = `<script>
document.querySelectorAll('.language-switcher a').forEach(link => link.addEventListener('click', () => {
  const chapters = [...document.querySelectorAll('.chapter')];
  const linked = location.hash && document.getElementById(location.hash.slice(1))?.matches('.chapter') ? location.hash : '';
  const active = chapters.findLast(chapter => chapter.getBoundingClientRect().top <= innerHeight * .35);
  link.hash = (scrollY < 50 && linked) || (active ? '#' + active.id : linked);
}));
</script>`;

function makeLocalePage(locale, page, source) {
  let current = source.replace('<html lang="es"', `<html lang="${locale}"`)
    .replace(/<title>([^<]*)<\/title>/, (match, title) => `<title>${translateOutput(locale, title)}</title>`);
  if (locale !== "es") current = current.replaceAll('href="./favicon.svg"', 'href="../favicon.svg"')
    .replaceAll('data-media="./media/', 'data-media="../media/')
    .replaceAll('src="./media/', 'src="../media/');
  const localized = localizeMarkup(current, locale);
  return page === "consola.html"
    ? localized.replace('<a class="console-exit-hint"', `${languageNav(locale, page)}\n    <a class="console-exit-hint"`)
    : localized.replace(/(<body[^>]*>)/, `$1\n  ${languageNav(locale, page)}${page === "texto.html" ? "" : keepLanguageSection}`);
}

for (const locale of ["es", "ca", "en"]) {
  if (locale !== "es") await mkdir(new URL(`./${locale}/`, import.meta.url), { recursive: true });
  for (const [name, source] of outputs) {
    const html = makeLocalePage(locale, name, source).replace(/[ \t]*\r?\n/g, "\n");
    const target = locale === "es" ? `./${name}` : `./${locale}/${name}`;
    await writeFile(new URL(target, import.meta.url), html, "utf8");
    console.log(target + " · " + Math.round(Buffer.byteLength(html) / 1024) + " KB");
  }
}
await writeFile(new URL("./favicon.svg", import.meta.url), favicon, "utf8");
