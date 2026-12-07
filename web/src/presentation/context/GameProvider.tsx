import { type ReactNode, useCallback } from "react";
import { useLocation } from "react-router-dom";
import { isStandaloneRoutePath } from "../routing/standaloneRoutes";
import { useQuery } from "@tanstack/react-query";

import { getLatestGame } from "../../data/games";
import { queryKeys } from "../../data/queryKeys";
import { SANITY_FRESHNESS } from "../../data/sanity/freshness";
import { reportError } from "../../lib/errors/errorLogger";
import { GameContext } from "./GameContext";
import { useInitialData } from "./useInitialData";
import { getGameProviderSnapshot } from "./gameProvider.utils";

type GameProviderProps = {
  children: ReactNode;
};

export const GameProvider = ({ children }: GameProviderProps) => {
  const { pathname } = useLocation();
  const { initialData, isBootstrapPending } = useInitialData();
  const initialSnapshot = getGameProviderSnapshot(initialData);
  const canFetchLatestGame =
    !isStandaloneRoutePath(pathname) && !(pathname === "/" && isBootstrapPending);
  const latestGameQuery = useQuery({
    queryKey: queryKeys.games.latest,
    queryFn: async ({ signal }) => {
      try {
        return await getLatestGame({ signal });
      } catch (nextError) {
        if (signal.aborted) throw nextError;
        reportError(nextError, {
          source: "GameProvider",
          action: "refresh_latest_game",
        });
        throw nextError;
      }
    },
    enabled: canFetchLatestGame,
    networkMode: "always",
    initialData: initialSnapshot.game ?? undefined,
    refetchInterval: SANITY_FRESHNESS.latestGame.refetchInterval,
    refetchOnMount: "always",
    staleTime: SANITY_FRESHNESS.latestGame.staleTime,
  });
  const game = latestGameQuery.data === undefined
    ? initialSnapshot.game
    : latestGameQuery.data;
  const loading =
    (pathname === "/" && isBootstrapPending && initialSnapshot.loading && !game) ||
    (latestGameQuery.isLoading && typeof latestGameQuery.data === "undefined");
  const error = game ? null : latestGameQuery.error;

  const refetch = useCallback(async () => {
    await latestGameQuery.refetch();
  }, [latestGameQuery]);

  return (
    <GameContext.Provider
      value={{
        game,
        loading,
        error,
        refetch,
      }}
    >
      {children}
    </GameContext.Provider>
  );
};
