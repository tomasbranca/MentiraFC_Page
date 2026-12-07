import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { after, before, describe, it } from "node:test";
import { chromium, firefox, webkit } from "playwright-core";
import { build, preview } from "vite";

const sanityHost = "resilience-test.api.sanity.io";
const authHost = "resilience-test.supabase.co";
const sentryHost = "o123.ingest.sentry.io";
const engine = process.env.BROWSER_ENGINE || "chromium";
const browserType = { chromium, firefox, webkit }[engine];
assert.ok(browserType, `Motor desconocido: ${engine}`);
const startupMessage = "No pudimos iniciar Mentira FC";
const news = {
  _id: "news-test",
  title: "Noticia de resiliencia",
  date: "2026-01-01",
  slug: "resiliencia",
  imageUrl: "/og_image.png",
};
const notice = "No pudimos cargar la pagina";
const visible = (locator, timeout = 8000) => locator.waitFor({ timeout });

let tempDir;
let browser;
let server;
let origin;
let entryPath;
let securityHeaders;
let firstDependency;

before(async () => {
  tempDir = await mkdtemp(join(tmpdir(), "mentira-resilience-"));
  const outDir = join(tempDir, "dist");
  const cert = join(tempDir, "fixture-cert.pem");
  const key = join(tempDir, "fixture-key.pem");
  execFileSync("openssl", [
    "req", "-x509", "-noenc", "-newkey", "rsa:2048", "-days", "1",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1",
    "-keyout", key, "-out", cert,
  ], { stdio: "pipe" });
  Object.assign(process.env, {
    VITE_SANITY_PROJECT_ID: "resilience-test",
    VITE_SANITY_DATASET: "fixtures",
    VITE_SANITY_API_VERSION: "2025-01-01",
    VITE_SUPABASE_URL: `https://${authHost}`,
    VITE_SUPABASE_PUBLISHABLE_KEY: "fixture-key",
    VITE_SENTRY_DSN: `https://public@${sentryHost}/1`,
    VITE_ENABLE_ANALYTICS: "true",
    SENTRY_AUTH_TOKEN: "",
  });

  const deployment = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url)));
  const globalHeaders = deployment.headers.find(({ source }) => source === "/(.*)");
  securityHeaders = Object.fromEntries(globalHeaders.headers.map(({ key, value }) => [key, value]));
  const { source } = deployment.rewrites.find(({ destination }) => destination === "/index.html");
  const spaRoute = new RegExp(`^${source}$`);
  const config = { logLevel: "error", build: { outDir, manifest: true } };
  const built = await build(config);
  const chunks = new Map(built.output
    .filter((item) => item.type === "chunk")
    .map((chunk) => [chunk.fileName, chunk]));
  const manifest = JSON.parse(await readFile(join(outDir, ".vite/manifest.json")));
  const entry = manifest["index.html"];
  entryPath = `/${entry.file}`;
  firstDependency = `/${manifest[entry.imports[0]].file}`;

  const seen = new Set();
  function inspectStartup(file, ancestors = []) {
    assert.ok(!ancestors.includes(file), `Ciclo estático: ${[...ancestors, file].join(" → ")}`);
    if (seen.has(file)) return 0;
    seen.add(file);
    const chunk = chunks.get(file);
    assert.ok(chunk, `Módulo de entrada inexistente: ${file}`);
    const optional = chunk.moduleIds.filter((id) =>
      /\/node_modules\/(?:@portabletext\/editor|@sentry\/|@vercel\/(?:analytics|speed-insights))/.test(id),
    );
    assert.deepEqual(optional, [], `Dependencias opcionales en el arranque: ${file}`);
    return gzipSync(chunk.code).byteLength + chunk.imports.reduce(
      (total, dependency) => total + inspectStartup(dependency, [...ancestors, file]), 0,
    );
  }
  const startupBytes = inspectStartup(entry.file);
  assert.ok(startupBytes < 220 * 1024, `El arranque supera 220 KiB gzip: ${startupBytes} bytes`);

  server = await preview({
    ...config,
    appType: "mpa",
    preview: {
      host: "127.0.0.1",
      port: 0,
      https: { key: await readFile(key), cert: await readFile(cert) },
      headers: securityHeaders,
    },
    plugins: [{
      name: "production-spa-rewrite",
      configurePreviewServer({ middlewares }) {
        middlewares.use((req, _res, next) => {
          const { pathname } = new URL(req.url, "http://localhost");
          if (spaRoute.test(pathname)) req.url = "/index.html";
          next();
        });
      },
    }],
  });
  origin = `https://127.0.0.1:${server.httpServer.address().port}`;
  browser = await browserType.launch({
    ...(engine === "chromium" && process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {}),
  });
});

after(async () => {
  await browser?.close();
  await server?.close();
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
});

async function withPage(run, {
  intercept, viewport, expiredSession = false, javaScriptEnabled = true,
} = {}) {
  // Only the temporary local fixture uses a self-signed certificate.
  const context = await browser.newContext({ viewport, javaScriptEnabled, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const traffic = { documents: 0, home: 0, footer: 0, auth: 0, chunks: 0 };
  try {
    if (expiredSession) {
      await page.addInitScript(() => {
        localStorage.setItem("sb-resilience-test-auth-token", JSON.stringify({
          access_token: "fixture-access-token",
          refresh_token: "fixture-refresh-token",
          expires_at: 1,
          user: { id: "fixture-user", aud: "authenticated" },
        }));
      });
    }
    // Playwright disables the HTTP cache while routing. All external traffic
    // is answered locally, failed, or deliberately kept pending.
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const query = url.searchParams.get("query") ?? "";
      const json = (data) => route.fulfill({
        json: data,
        headers: { "access-control-allow-origin": "*" },
      });

      if (request.resourceType() === "document") traffic.documents++;
      if (query.includes('"latestGame":')) traffic.home++;
      if (query.includes('_type == "footerSettings"')) traffic.footer++;
      if (url.hostname === authHost && request.method() === "POST") traffic.auth++;

      if (await intercept?.({ route, request, url, query, traffic, json })) return;

      if (url.hostname === sentryHost) return json({ id: "fixture-event" });
      if (url.origin === origin) {
        if (url.pathname.startsWith("/_vercel/")) return route.abort("failed");
        if (url.pathname === "/api/admin") {
          return json({ data: { enabled: false, message: "", updatedAt: null } });
        }
        if (url.pathname.startsWith("/api/")) return json({ data: [] });
        return route.continue();
      }
      if ([sanityHost, "resilience-test.apicdn.sanity.io"].includes(url.hostname)) {
        if (query.includes('"latestGame":')) return json({ result: { news: [news], latestGame: null } });
        if (query.includes('"items":')) return json({ result: { items: [news], total: 1 } });
        if (query.includes('slug.current == $slug')) return json({ result: news });
        if (query.includes('_type == "footerSettings"')) return json({ result: { contactEmail: "fixture@example.test" } });
        if (query.includes("coalesce(") && !query.includes('_type == "events"')) return json({ result: null });
        return json({ result: [] });
      }
      return route.abort();
    });

    await run(page, traffic);
  } finally {
    await context.close();
  }
}

const open = (page, path = "/") => page.goto(origin + path, { waitUntil: "domcontentloaded" });
const headline = (page) => page.getByText(news.title, { exact: true }).filter({ visible: true }).first();

describe(`resiliencia del arranque en ${engine}`, { concurrency: 3 }, () => {
  it("sirve el documento con CSP de producción y conserva el montaje si fallan APIs opcionales", { timeout: 26000 }, async () => {
    await withPage(async (page) => {
      await page.addInitScript(() => {
        delete AbortSignal.prototype.throwIfAborted;
        PerformanceObserver.prototype.observe = function () {
          throw new TypeError("fixture: unsupported PerformanceObserver option");
        };
      });

      const response = await open(page);
      assert.equal(response.headers()["content-security-policy"], securityHeaders["Content-Security-Policy"]);
      await visible(headline(page));
      assert.equal(await page.locator("#startup-recovery").isVisible(), false);
      assert.equal(await page.locator("#startup-recovery").getAttribute("hidden"), "");

      const policy = await page.evaluate(() => {
        if (!window.trustedTypes) return null;
        const element = document.createElement("script");
        element.src = "/_vercel/insights/script.js";
        try {
          element.src = "/otro-script.js";
          return "unexpected";
        } catch (error) {
          return error.name;
        }
      });
      if (engine === "chromium" || policy !== null) assert.equal(policy, "TypeError");

      const missing = await page.request.get(origin + "/assets/missing-AbCd1234.js", { timeout: 6000 });
      assert.equal(missing.status(), 404);
      assert.doesNotMatch(missing.headers()["content-type"] ?? "", /text\/html/);
    });
  });

  it("permite reintentar si falta el módulo principal sin recargas infinitas", { timeout: 38000 }, async () => {
    let restoreEntry = false;
    let entryFailures = 0;

    await withPage(async (page, traffic) => {
      await page.addInitScript(() => sessionStorage.setItem("mentira-fc:lazy-reload", "1"));
      await page.goto(origin, { waitUntil: "commit" }).catch((error) => {
        if (!/aborted|interrupted|cancelled/i.test(String(error))) throw error;
      });
      await visible(page.getByRole("heading", { name: startupMessage }), 18000);
      assert.equal(traffic.home, 0);
      assert.ok(entryFailures >= 1);
      assert.equal(traffic.documents, 1);

      restoreEntry = true;
      const link = page.getByRole("link", { name: "Volver a intentar" });
      const button = await link.boundingBox();
      assert.ok(button);
      // Click without waiting for Playwright's navigation heuristic during reload.
      await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
      await visible(headline(page));
      assert.equal(traffic.documents, 2);
    }, {
      intercept: async ({ route, url }) => {
        if (url.pathname !== entryPath || restoreEntry) return false;
        entryFailures++;
        await route.fulfill({ status: 404, contentType: "text/plain", body: "Not found" });
        return true;
      },
    });
  });

  it("detecta una dependencia del módulo principal servida como HTML", { timeout: 24000 }, async () => {
    await withPage(async (page, traffic) => {
      await page.goto(origin, { waitUntil: "commit" }).catch((error) => {
        if (!/aborted|interrupted|cancelled/i.test(String(error))) throw error;
      });
      await visible(page.getByRole("heading", { name: startupMessage }), 18000);
      assert.equal(traffic.home, 0);
      assert.ok(traffic.documents <= 2);
    }, {
      intercept: async ({ route, url }) => {
        if (url.pathname !== firstDependency) return false;
        await route.fulfill({
          status: 200,
          contentType: "text/html",
          headers: { "x-content-type-options": "nosniff" },
          body: "<!doctype html><title>Rewrite de SPA</title>",
        });
        return true;
      },
    });
  });

  it("muestra ayuda con JavaScript desactivado", { timeout: 10000 }, async () => {
    await withPage(async (page, traffic) => {
      await open(page);
      await visible(page.getByRole("heading", { name: startupMessage }));
      await visible(page.getByText("Si JavaScript está desactivado, activalo para ingresar."));
      assert.equal(traffic.home, 0);
    }, { javaScriptEnabled: false });
  });

  it("revela la salida aun con todos los scripts bloqueados", { timeout: 27000 }, async () => {
    await withPage(async (page, traffic) => {
      await page.goto(origin, { waitUntil: "commit" });
      await visible(page.getByRole("heading", { name: startupMessage }), 23000);
      await visible(page.getByRole("link", { name: "Volver a intentar" }));
      assert.equal(traffic.home, 0);
      assert.equal(traffic.documents, 1);
    }, {
      intercept: async ({ route, request }) => {
        if (request.resourceType() !== "script") return false;
        await route.abort("failed");
        return true;
      },
    });
  });

  it("renderiza en caché fría y red lenta mientras el footer y la sesión siguen pendientes", { timeout: 18000 }, async () => {
    await withPage(async (page, traffic) => {
      await open(page);
      await visible(headline(page));
      assert.equal(traffic.footer >= 1, true);
      assert.equal(await page.locator("#home-lcp-image-preload").getAttribute("href"), news.imageUrl);
      assert.equal(traffic.auth >= 1, true);
      await visible(page.locator("footer").getByText("Contacto", { exact: true }));
      await page.locator('nav a[href="/noticias"]').first().click();
      await page.waitForURL("**/noticias");
      await visible(headline(page));
      assert.equal(traffic.documents, 1);
    }, {
      expiredSession: true,
      viewport: { width: 1280, height: 800 },
      intercept: async ({ request, url, query, json }) => {
        if (url.hostname === authHost) {
          if (request.method() === "OPTIONS") {
            await json({});
          }
          return true;
        }
        if (query.includes('_type == "footerSettings"')) return true;
        if (!query.includes('"latestGame":')) return false;
        await new Promise((resolve) => setTimeout(resolve, 1200));
        await json({ result: { news: [news], latestGame: null } });
        return true;
      },
    });
  });

  it("reserva el espacio del carrusel y mantiene el menú usable en móvil", { timeout: 12000 }, async () => {
    let releaseNews;
    const pendingNews = new Promise((resolve) => { releaseNews = resolve; });

    await withPage(async (page) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await open(page);

      const loading = page.getByRole("status").filter({ hasText: "Cargando noticias" });
      await visible(loading);
      const carousel = page.locator(".carousel-wrapper");
      const placeholder = await carousel.boundingBox();
      const header = await page.locator("header").boundingBox();
      assert.ok(placeholder.y - (header.y + header.height) <= 8);
      assert.equal(await loading.locator("span").evaluate((indicator) =>
        getComputedStyle(indicator).animationName), "none");
      assert.equal(await page.getByLabel("Cargando más noticias").count(), 0);

      await page.getByRole("button", { name: "Abrir menú" }).click();
      await visible(page.locator(".mobile-menu.open"));
      await page.getByRole("button", { name: "Cerrar menú" }).click();

      releaseNews();
      await visible(headline(page));
      const loaded = await carousel.boundingBox();
      assert.equal(loaded.y, placeholder.y);
      assert.equal(loaded.height, placeholder.height);
      assert.equal(await loading.count(), 0);
      assert.equal(await page.getByLabel("Cargando más noticias").count(), 0);
    }, {
      viewport: { width: 390, height: 844 },
      intercept: async ({ query, json }) => {
        if (!query.includes('"latestGame":')) return false;
        await pendingNews;
        await json({ result: { news: [news], latestGame: null } });
        return true;
      },
    });
  });

  it("termina una consulta crítica pendiente y permite recuperar Home en el mismo documento", { timeout: 18000 }, async () => {
    await withPage(async (page, traffic) => {
      const reportedTimeout = page.waitForRequest((request) =>
        new URL(request.url()).hostname === sentryHost &&
        Boolean(request.postData()?.includes("bootstrap_background_hydration")),
      { timeout: 16000 });
      await open(page);
      await visible(page.getByRole("heading", { name: notice }), 12000);
      assert.match((await reportedTimeout).postData(), /TimeoutError/);
      assert.equal(traffic.home, 1);
      await page.getByRole("button", { name: "Volver a intentar" }).click();
      await visible(headline(page));
      assert.equal(traffic.home, 2);
      assert.equal(traffic.documents, 1);
    }, {
      viewport: { width: 390, height: 844 },
      intercept: ({ query, traffic }) => query.includes('"latestGame":') && traffic.home === 1,
    });
  });

  it("recupera un fallo de la API directa con un único intento al CDN", { timeout: 10000 }, async () => {
    await withPage(async (page, traffic) => {
      await open(page);
      await visible(headline(page));
      assert.equal(traffic.home, 2);
      assert.equal(traffic.documents, 1);
    }, {
      viewport: { width: 820, height: 1024 },
      intercept: async ({ query, traffic, route }) => {
        if (!query.includes('"latestGame":') ||
            new URL(route.request().url()).hostname !== sanityHost) return false;
        await route.abort("failed");
        return true;
      },
    });
  });

  it("conserva una noticia aunque fallen sus consultas secundarias", { timeout: 10000 }, async () => {
    await withPage(async (page) => {
      await open(page, "/noticias/resiliencia");
      await visible(page.getByRole("heading", { name: news.title }));
      assert.equal(await page.getByRole("heading", { name: notice }).count(), 0);
    }, {
      intercept: ({ query }) => query.includes('slug.current != $slug') ||
        query.includes('_type == "footerSettings"'),
    });
  });

  it("publica el fallback si el módulo de bootstrap queda pendiente", { timeout: 18000 }, async () => {
    await withPage(async (page, traffic) => {
      await open(page);
      await visible(page.getByRole("heading", { name: notice }), 14000);
      assert.equal(traffic.home, 0);
      assert.equal(traffic.documents, 1);
    }, {
      intercept: ({ url }) => /\/assets\/getRouteInitialData-[^/]+\.js$/.test(url.pathname),
    });
  });

  it("envía al login desde una ruta protegida si la sesión queda pendiente", { timeout: 17000 }, async () => {
    await withPage(async (page, traffic) => {
      await open(page, "/mi-cuenta");
      await page.waitForURL("**/ingresar", { timeout: 12000 });
      assert.ok(traffic.auth >= 1);
      assert.equal(traffic.documents, 1);
    }, {
      expiredSession: true,
      intercept: async ({ url, request, json }) => {
        if (url.hostname !== authHost) return false;
        if (request.method() === "OPTIONS") await json({});
        return true;
      },
    });
  });

  it("muestra la salida del error de chunk tras una sola recarga", { timeout: 12000 }, async () => {
    await withPage(async (page, traffic) => {
      await open(page, "/noticias").catch((error) => {
        // The automatic recovery can interrupt the first navigation.
        if (!String(error).includes("net::ERR_ABORTED")) throw error;
      });
      await visible(page.getByRole("heading", { name: "Hubo un problema al cargar el sitio" }));
      assert.ok(traffic.chunks >= 2);
      assert.equal(traffic.documents, 2);
    }, {
      intercept: async ({ url, route, traffic }) => {
        if (!/\/assets\/News-[^/]+\.js$/.test(url.pathname)) return false;
        traffic.chunks++;
        await route.abort("failed");
        return true;
      },
    });
  });
});
