import { throwIfAborted } from "../../../../lib/withDeadline";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { getTournamentGames } from "../../../../data/games";
import { getGoalEvents } from "../../../../data/events";
import { getHomeCriticalData } from "../../../../data/getInitialData";
import { getNews } from "../../../../data/news";
import { getPlayers } from "../../../../data/players";
import { queryKeys } from "../../../../data/queryKeys";
import { SANITY_FRESHNESS } from "../../../../data/sanity/freshness";
import { getTournament } from "../../../../data/tournament";
import { reportError } from "../../../../lib/errors/errorLogger";
import { useInitialData } from "../../../context/useInitialData";
import {
  getDeferredHomeQueryBehavior,
  hasCompleteDeferredHomeData,
  isDeferredHomeDataPending,
  resolveHomeData,
} from "./useHomeData.utils";

type IdleWindow = Window &
  typeof globalThis & {
    requestIdleCallback?: (callback: IdleRequestCallback) => number;
    cancelIdleCallback?: (handle: number) => void;
  };

const DEFERRED_HOME_DATA_DELAY_MS = 4500;

export const useHomeData = () => {
  const { initialData, isBootstrapPending } = useInitialData();
  const queryClient = useQueryClient();
  const year = new Date().getFullYear();
  const hasInitialHomeCriticalData =
    initialData.news.length > 0 || initialData.latestGame !== null;

  const homeCriticalQuery = useQuery({
    queryKey: queryKeys.home.critical,
    queryFn: async ({ signal }) => {
      try {
        return await getHomeCriticalData(signal);
      } catch (error) {
        if (signal.aborted) throw error;
        reportError(error, {
          page: "Home",
          action: "refresh_home_critical_data",
        });
        throw error;
      }
    },
    enabled: !isBootstrapPending,
    retry: false,
    networkMode: "always",
    initialData: hasInitialHomeCriticalData ? initialData : undefined,
    placeholderData: hasInitialHomeCriticalData ? initialData : undefined,
    refetchInterval: SANITY_FRESHNESS.news.refetchInterval,
    refetchOnMount: true,
    staleTime: SANITY_FRESHNESS.news.staleTime,
  });

  const homeScope = initialData.bootstrapScope === "full"
    ? "full"
    : homeCriticalQuery.data ? "home-critical" : initialData.bootstrapScope;
  const [shouldStartDeferredHomeData, setShouldStartDeferredHomeData] =
    useState(() =>
      homeScope === "home-critical" &&
      hasCompleteDeferredHomeData(
        queryClient.getQueryData(queryKeys.home.deferred)
      )
    );
  const cachedDeferredHomeData = queryClient.getQueryData(
    queryKeys.home.deferred
  );
  const hasCachedDeferredHomeData = hasCompleteDeferredHomeData(
    cachedDeferredHomeData
  );
  const initialDeferredHomeData =
    homeScope === "full" &&
    hasCompleteDeferredHomeData(initialData)
      ? initialData
      : undefined;
  const deferredHomeSeed = cachedDeferredHomeData ?? initialDeferredHomeData;
  const deferredHomeQueryBehavior =
    getDeferredHomeQueryBehavior(deferredHomeSeed);
  const shouldHydrateDeferredData =
    homeScope === "full" ||
    (homeScope === "home-critical" &&
      (shouldStartDeferredHomeData || hasCachedDeferredHomeData));

  useEffect(() => {
    if (homeScope !== "home-critical" || hasCachedDeferredHomeData) return;

    const timeoutId = window.setTimeout(() => {
      setShouldStartDeferredHomeData(true);
    }, DEFERRED_HOME_DATA_DELAY_MS);

    return () => window.clearTimeout(timeoutId);
  }, [hasCachedDeferredHomeData, homeScope]);

  const deferredHomeQuery = useQuery({
    queryKey: queryKeys.home.deferred,
    enabled: shouldHydrateDeferredData,
    networkMode: "always",
    queryFn: async ({ signal }) => {
      const [players, goalEvents, tournament, tournamentGames] =
        await Promise.allSettled([
          getPlayers({ signal }),
          getGoalEvents({ year, signal }),
          getTournament({ signal }),
          getTournamentGames({ signal }),
        ]);

      throwIfAborted(signal);

      const keepResult = <T,>(
        result: PromiseSettledResult<T>,
        key: readonly unknown[],
        fallback: T,
      ): T => {
        if (result.status === "fulfilled") {
          queryClient.setQueryData(key, result.value);
          return result.value;
        }
        reportError(result.reason, {
          page: "Home",
          action: "load_deferred_home_data",
          dataset: key[0],
        });
        const cached = queryClient.getQueryData<T>(key);
        return cached === undefined ? fallback : cached;
      };

      return {
        players: keepResult(players, queryKeys.players.all, initialData.players),
        goalEvents: keepResult(goalEvents, queryKeys.events.goals(year), initialData.goalEvents),
        tournament: keepResult(tournament, queryKeys.tournaments.current, initialData.tournament),
        tournamentGames: keepResult(tournamentGames, queryKeys.games.tournamentFinished, initialData.tournamentGames),
      };
    },
    staleTime: deferredHomeQueryBehavior.staleTime,
    refetchOnMount: deferredHomeQueryBehavior.refetchOnMount,
    refetchInterval: SANITY_FRESHNESS.liveStats.refetchInterval,
    initialData: initialDeferredHomeData,
    placeholderData: initialDeferredHomeData,
  });

  const deferredHomePayload =
    deferredHomeQuery.data ?? cachedDeferredHomeData ?? initialDeferredHomeData;
  const deferredHomeData = hasCompleteDeferredHomeData(deferredHomePayload)
    ? deferredHomePayload
    : null;

  useEffect(() => {
    if (!homeCriticalQuery.data) {
      return;
    }

    queryClient.setQueryData(
      queryKeys.games.latest,
      homeCriticalQuery.data.latestGame
    );
  }, [homeCriticalQuery.data, queryClient]);

  useEffect(() => {
    if (homeScope !== "home-critical") {
      return;
    }

    const prefetchNews = () => {
      void queryClient.prefetchQuery({
        queryKey: queryKeys.news.all,
        queryFn: getNews,
        staleTime: 1000 * 60,
      });
    };

    const idleWindow = window as IdleWindow;

    if (idleWindow.requestIdleCallback && idleWindow.cancelIdleCallback) {
      const idleId = idleWindow.requestIdleCallback(prefetchNews);
      return () => idleWindow.cancelIdleCallback?.(idleId);
    }

    const timeoutId = window.setTimeout(prefetchNews, 250);
    return () => window.clearTimeout(timeoutId);
  }, [homeScope, queryClient]);

  const homeData = useMemo(() => {
    const homeCriticalData = homeCriticalQuery.data;
    const baseData = homeCriticalData
      ? {
          ...initialData,
          news: homeCriticalData.news,
          latestGame: homeCriticalData.latestGame,
        }
      : initialData;

    return resolveHomeData(baseData, deferredHomeData, year);
  }, [deferredHomeData, homeCriticalQuery.data, initialData, year]);

  const isDeferredHomeLoading = isDeferredHomeDataPending(
    homeScope,
    Boolean(deferredHomeData),
    deferredHomeQuery.isError
  );

  return {
    ...homeData,
    year,
    isDeferredHomeLoading,
    isCriticalLoading: isBootstrapPending || homeCriticalQuery.isLoading,
    hasCriticalError: homeCriticalQuery.isError && !homeCriticalQuery.data,
    retryCritical: () => void homeCriticalQuery.refetch(),
  };
};
