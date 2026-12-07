import { lazy, type ComponentType } from "react";
import { reportError } from "./errors/errorLogger";
import { withDeadline } from "./withDeadline";

const RELOAD_GUARD_KEY = "mentira-fc:lazy-reload";

const CHUNK_LOAD_ERROR_PATTERNS = [
  "failed to fetch dynamically imported module",
  "importing a module script failed",
  "loading chunk",
  "chunkloaderror",
  "error loading dynamically imported module",
  "failed to load module script",
  "unable to preload css for",
];

const getErrorMessage = (error: unknown) => {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error ?? "");
};

const shouldReloadForChunkError = (error: unknown) => {
  const message = getErrorMessage(error).toLowerCase();

  return CHUNK_LOAD_ERROR_PATTERNS.some((pattern) =>
    message.includes(pattern)
  );
};

// Keep the guard for the whole tab session. Other successful chunks may
// finish before the chunk that caused the previous document to reload.
const tryReload = () => {
  if (typeof window === "undefined" || window.navigator?.onLine === false) return;

  try {
    if (sessionStorage.getItem(RELOAD_GUARD_KEY) === "1") return;
    sessionStorage.setItem(RELOAD_GUARD_KEY, "1");
    window.location.reload();
  } catch (error) {
    reportError(error, { scope: "lazyWithReload", action: "reload_unavailable" });
  }
};

export const reloadForChunkError = (error: unknown) => {
  if (shouldReloadForChunkError(error)) tryReload();
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LazyComponent = ComponentType<any>;
type LazyModule<TComponent extends LazyComponent> = { default: TComponent };
type LazyOptions = { reload?: boolean };

export const resolveLazyImportWithReload = async <
  TComponent extends LazyComponent,
  T extends LazyModule<TComponent>,
>(
  importer: () => Promise<T>,
  { reload = true }: LazyOptions = {},
) => {
  try {
    return await withDeadline(importer, 12000, "El módulo no respondió a tiempo");
  } catch (error) {
    const chunkFailure = shouldReloadForChunkError(error);
    reportError(error, {
      scope: "lazyWithReload",
      action: chunkFailure ? "chunk_load_failed" : "module_load_failed",
    });
    if (reload && chunkFailure) tryReload();
    throw error;
  }
};

export const lazyWithReload = <
  TComponent extends LazyComponent,
  T extends LazyModule<TComponent>,
>(
  importer: () => Promise<T>,
  options?: LazyOptions,
) => lazy(() => resolveLazyImportWithReload(importer, options));
