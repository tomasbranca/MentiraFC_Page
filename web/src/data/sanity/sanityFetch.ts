import { withDeadline } from "../../lib/withDeadline";

import {
  resolveSanityReadClient,
  type SanityReadClient,
} from "./client";

type SanityQueryResponse<T> = {
  result?: T;
  error?: {
    description?: string;
    message?: string;
  };
};

type SanityQueryOptions = {
  params?: Record<string, string | number | boolean>;
  client?: SanityReadClient;
  useCdn?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
};

export class SanityTransportError extends Error {
  constructor(cause: TypeError) {
    super(cause.message, { cause });
    this.name = "SanityTransportError";
  }
}

const getSanityQueryUrl = (
  query: string,
  options: SanityQueryOptions = {}
): string => {
  const { params } = options;
  const client = resolveSanityReadClient(options);
  const projectId = import.meta.env.VITE_SANITY_PROJECT_ID;
  const dataset = import.meta.env.VITE_SANITY_DATASET;
  const apiVersion = import.meta.env.VITE_SANITY_API_VERSION;

  if (!projectId || !dataset || !apiVersion) {
    throw new Error("Sanity environment variables are not configured");
  }

  const url = new URL(
    `https://${projectId}.${
      client.useCdn ? "apicdn" : "api"
    }.sanity.io/v${apiVersion}/data/query/${dataset}`
  );

  url.searchParams.set("query", query);
  url.searchParams.set("perspective", "published");

  if (params) {
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(`$${key}`, JSON.stringify(value));
    }
  }

  return url.toString();
};

export const fetchSanityQuery = async <T>(
  query: string,
  options?: SanityQueryOptions
): Promise<T> => {
  const client = resolveSanityReadClient(options);
  const url = getSanityQueryUrl(query, options);

  return withDeadline(async (signal) => {
    const response = await fetch(url, { cache: client.requestCache, signal })
      .catch((error: unknown) => {
        if (!signal.aborted && error instanceof TypeError) {
          throw new SanityTransportError(error);
        }
        throw error;
      });
    const payload = (await response.json()) as SanityQueryResponse<T>;

    if (!response.ok || payload.error) {
      throw new Error(
        payload.error?.description ??
          payload.error?.message ??
          `Sanity query failed with status ${response.status}`
      );
    }

    if (typeof payload.result === "undefined") {
      throw new Error("Sanity query returned no result");
    }

    return payload.result;
  }, options?.timeoutMs ?? 8000, "Sanity no respondió a tiempo", options?.signal);
};
