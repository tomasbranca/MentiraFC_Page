import { afterEach, describe, expect, it, vi } from "vitest";
import { getHomeCriticalData, getInitialData } from "./getInitialData";
import { getRouteInitialData } from "./getRouteInitialData";
import { fetchSanityQuery } from "./sanity/sanityFetch";
import { HOME_CRITICAL_QUERY } from "./sanity/queries/home.queries";
import { NEWS_QUERY } from "./sanity/queries/news.queries";

vi.mock("../lib/errors/errorLogger", () => ({ reportError: vi.fn() }));

const news = { _id: "news-test", title: "Noticia de prueba", date: "2026-01-01", slug: "prueba" };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function mockSanity(fetch: typeof globalThis.fetch) {
  vi.stubEnv("VITE_SANITY_PROJECT_ID", "test");
  vi.stubEnv("VITE_SANITY_DATASET", "test");
  vi.stubEnv("VITE_SANITY_API_VERSION", "2025-01-01");
  vi.stubGlobal("fetch", fetch);
}

describe("carga inicial", () => {
  it("publica Home sin consultar el footer", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({
      result: { news: [news], latestGame: null },
    })).mockImplementation(() => new Promise(() => {}));
    mockSanity(fetch);

    await expect(getHomeCriticalData()).resolves.toMatchObject({
      bootstrapScope: "home-critical",
      news: [{ title: news.title }],
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get("query")).toBe(HOME_CRITICAL_QUERY);
  }, 1000);

  it("cancela una petición pendiente y devuelve un timeout", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise(() => {}));
    mockSanity(fetch);
    const assertion = expect(fetchSanityQuery("*")).rejects.toMatchObject({
      name: "TimeoutError",
    });
    await vi.advanceTimersByTimeAsync(8000);
    await assertion;
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it("cancela la lectura del cuerpo si se cancela la operación principal", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const json = vi.fn(() => new Promise(() => {}));
    const response = new Response();
    response.json = json;
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response);
    mockSanity(fetch);
    const assertion = expect(fetchSanityQuery("*", { signal: controller.signal }))
      .rejects.toMatchObject({ name: "AbortError" });

    await vi.advanceTimersByTimeAsync(10);
    expect(json).toHaveBeenCalledOnce();
    controller.abort();
    await assertion;
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aplica el mismo plazo cuando solo el cuerpo queda pendiente", async () => {
    vi.useFakeTimers();
    const response = new Response();
    response.json = () => new Promise(() => {});
    mockSanity(vi.fn().mockResolvedValue(response));

    const assertion = expect(fetchSanityQuery("*", { timeoutMs: 100 }))
      .rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
  });

  it("acepta un resultado lento dentro del límite", async () => {
    vi.useFakeTimers();
    mockSanity(() => new Promise((resolve) => {
      setTimeout(() => resolve(Response.json({ result: [1] })), 7000);
    }));
    const assertion = expect(fetchSanityQuery("*")).resolves.toEqual([1]);
    await vi.advanceTimersByTimeAsync(7000);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reintenta una sola vez un fallo de transporte de Home", async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    mockSanity(fetch);
    await expect(getRouteInitialData("/")).rejects.toThrow("Failed to fetch");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("usa el CDN publicado solo después de una falla de transporte de la API directa", async () => {
    const fetch = vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(Response.json({ result: { news: [news], latestGame: null } }));
    mockSanity(fetch);

    await expect(getRouteInitialData("/")).resolves.toMatchObject({
      news: [{ title: news.title }],
    });
    const urls = fetch.mock.calls.map(([input]) => new URL(input));
    expect(urls.map(({ hostname }) => hostname)).toEqual(["test.api.sanity.io", "test.apicdn.sanity.io"]);
    expect(urls[0].search).toBe(urls[1].search);
    expect(urls[1].searchParams.get("perspective")).toBe("published");
    expect(fetch.mock.calls[1][1]).toMatchObject({ cache: "no-store" });
  });

  it("no cambia de host ante una respuesta HTTP de permisos", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(
      { error: { message: "Forbidden" } },
      { status: 403 },
    ));
    mockSanity(fetch);

    await expect(getRouteInitialData("/")).rejects.toThrow("Forbidden");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("no cambia de host si se canceló la carga de Home", async () => {
    const controller = new AbortController();
    const fetch = vi.fn().mockImplementation(() => {
      controller.abort();
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    mockSanity(fetch);

    await expect(getRouteInitialData("/", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("conserva los resultados disponibles del bootstrap general", async () => {
    mockSanity(vi.fn<typeof globalThis.fetch>((input) => {
      const query = new URL(String(input)).searchParams.get("query");
      if (query === NEWS_QUERY) return Promise.resolve(Response.json({ result: [news] }));
      return Promise.reject(new TypeError("Failed to fetch"));
    }));

    await expect(getInitialData()).resolves.toMatchObject({
      bootstrapScope: "empty",
      news: [{ title: news.title }],
    });
  });
});
