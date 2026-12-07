import assert from "node:assert/strict";
import { it } from "node:test";
import { chromium, firefox, webkit } from "playwright-core";

const origin = new URL(process.env.SMOKE_URL || "https://mentirafc.com");
const engine = process.env.BROWSER_ENGINE || "chromium";
const browserType = { chromium, firefox, webkit }[engine];
assert.ok(browserType, `Motor desconocido: ${engine}`);

it(`renderiza portada y noticias públicas en ${engine}`, { timeout: 100000 }, async () => {
  const browser = await browserType.launch({
    ...(engine === "chromium" && process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {}),
    ...(process.env.SMOKE_PROXY ? { proxy: { server: process.env.SMOKE_PROXY } } : {}),
  });
  try {
    // Fresh anonymous contexts for both the entry route and a deep link.
    for (const [path, selector] of [
      ["/", "main .carousel-slide.active h2"],
      ["/noticias", 'main a[href^="/noticias/"]'],
    ]) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      try {
        const page = await context.newPage();
        const badModules = [];
        page.on("response", (response) => {
          const url = new URL(response.url());
          if (url.origin !== origin.origin || !url.pathname.startsWith("/assets/") ||
              !url.pathname.endsWith(".js")) return;
          const mime = response.headers()["content-type"] || "";
          if (!response.ok() || !/javascript|ecmascript/i.test(mime)) {
            badModules.push(`${response.status()} ${url.pathname} ${mime}`);
          }
        });

        const response = await page.goto(new URL(path, origin).href, {
          waitUntil: "domcontentloaded",
          timeout: 25000,
        });
        assert.ok(response?.ok(), `El documento ${path} falló con ${response?.status()}`);
        assert.match(response.headers()["content-security-policy"] || "", /require-trusted-types-for 'script'/);
        try {
          await page.locator(selector).filter({ visible: true }).first().waitFor({ timeout: 20000 });
        } catch (error) {
          const text = (await page.locator("body").innerText()).trim().slice(0, 350);
          throw new Error(`${path} no renderizó contenido. Módulos: ${badModules.join(", ")}. Texto: ${text}`, { cause: error });
        }
        assert.deepEqual(badModules, []);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
});
