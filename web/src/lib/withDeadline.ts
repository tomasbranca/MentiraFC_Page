function getAbortReason(signal?: AbortSignal): unknown {
  const reason = signal?.reason;
  return reason === undefined ? new DOMException("La operación se canceló", "AbortError") : reason;
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw getAbortReason(signal);
}

export async function withDeadline<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  label: string,
  parentSignal?: AbortSignal,
): Promise<T> {
  throwIfAborted(parentSignal);
  const controller = new AbortController();
  let abortReason: unknown;
  const stop = (reason: unknown) => {
    abortReason = reason;
    controller.abort(reason);
  };
  const abort = () => stop(getAbortReason(parentSignal));
  parentSignal?.addEventListener("abort", abort, { once: true });

  const timer = setTimeout(() => {
    stop(new DOMException(label, "TimeoutError"));
  }, timeoutMs);

  let rejectOnAbort: () => void = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    rejectOnAbort = () => reject(abortReason);
    controller.signal.addEventListener("abort", rejectOnAbort, { once: true });
  });

  try {
    return await Promise.race([
      interrupted,
      Promise.resolve().then(() => {
        throwIfAborted(controller.signal);
        return operation(controller.signal);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", abort);
    controller.signal.removeEventListener("abort", rejectOnAbort);
  }
}
