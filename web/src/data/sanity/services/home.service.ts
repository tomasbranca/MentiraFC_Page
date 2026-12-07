import { adaptGame } from "../adapters/games.adapter";
import { adaptNews } from "../adapters/news.adapter";
import { homeCdnFallbackClient, sanityFreshClient } from "../client";
import { HOME_CRITICAL_QUERY } from "../queries/home.queries";
import { fetchSanityQuery, SanityTransportError } from "../sanityFetch";

import { withDeadline } from "../../../lib/withDeadline";
import { reportError } from "../../../lib/errors/errorLogger";

import type { Game, NewsItem } from "../../../types/models";

type HomeCriticalResponse = {
  news?: unknown;
  latestGame?: unknown;
};

export const getHomeCriticalData = async (signal?: AbortSignal): Promise<{
  news: NewsItem[];
  latestGame: Game | null;
}> => {
  const data = await withDeadline(async (requestSignal) => {
    try {
      return await fetchSanityQuery<HomeCriticalResponse>(HOME_CRITICAL_QUERY, {
        signal: requestSignal,
        client: sanityFreshClient,
      });
    } catch (error) {
      if (!(error instanceof SanityTransportError) || requestSignal.aborted) throw error;

      reportError(error, {
        scope: "data:home",
        action: "fallback_to_sanity_cdn",
      });
      return fetchSanityQuery<HomeCriticalResponse>(HOME_CRITICAL_QUERY, {
        signal: requestSignal,
        client: homeCdnFallbackClient,
        timeoutMs: 2500,
      });
    }
  }, 8000, "La portada no respondió a tiempo", signal);

  return {
    news: adaptNews(data?.news),
    latestGame: adaptGame(data?.latestGame),
  };
};
