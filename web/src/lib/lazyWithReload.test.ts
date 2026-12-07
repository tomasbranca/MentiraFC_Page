import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolveLazyImportWithReload } from "./lazyWithReload";

const guardKey = "mentira-fc:lazy-reload";
const chunkError = new Error("Failed to fetch dynamically imported module");
const importFailure = () => Promise.reject(chunkError);
const importSuccess = async () => ({ default: () => null });

vi.mock("./errors/errorLogger", () => ({ reportError: vi.fn() }));

describe("lazyWithReload", () => {
  const reload = vi.fn();

  beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    vi.stubGlobal("window", { location: { reload }, navigator: { onLine: true } });
    reload.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("rechaza aunque la recarga solicitada no se ejecute", async () => {
    await expect(resolveLazyImportWithReload(importFailure)).rejects.toBe(chunkError);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(guardKey)).toBe("1");
  });

  it("mantiene el límite aunque otro chunk cargue después de recargar", async () => {
    sessionStorage.setItem(guardKey, "1");
    await resolveLazyImportWithReload(importSuccess);
    await expect(resolveLazyImportWithReload(importFailure)).rejects.toBe(chunkError);
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(guardKey)).toBe("1");
  });

  it("rechaza sin recargar cuando el almacenamiento no está disponible", async () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => { throw new DOMException("Denied", "SecurityError"); },
    });
    await expect(resolveLazyImportWithReload(importFailure)).rejects.toBe(chunkError);
    expect(reload).not.toHaveBeenCalled();
  });

  it("omite la recarga para un módulo secundario", async () => {
    await expect(resolveLazyImportWithReload(importFailure, { reload: false }))
      .rejects.toBe(chunkError);
    expect(reload).not.toHaveBeenCalled();
  });

  it("rechaza un import que queda pendiente", async () => {
    vi.useFakeTimers();
    const assertion = expect(resolveLazyImportWithReload(() => new Promise<never>(() => {})))
      .rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(12000);
    await assertion;
    expect(reload).not.toHaveBeenCalled();
  });
});
