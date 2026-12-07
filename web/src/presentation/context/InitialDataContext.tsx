import { type ReactNode, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import type { InitialDataPayload } from "../../data/initialDataPayload";
import { throwIfAborted, withDeadline } from "../../lib/withDeadline";
import { queryKeys } from "../../data/queryKeys";
import { queryClient } from "../../lib/queryClient";
import { reportError } from "../../lib/errors/errorLogger";
import { ROUTES } from "../../shared/routing";
import {
  HOME_CRITICAL_BACKGROUND_STALE_TIME,
  mergeHomeCriticalIntoInitialData,
  shouldLoadHomeCriticalData,
} from "./initialDataContext.utils";
import { InitialDataContext } from "./initialData.context";

type InitialDataProviderProps = {
  initialData: InitialDataPayload;
  isBootstrapPending?: boolean;
  children: ReactNode;
};

export const InitialDataProvider = ({
  initialData,
  isBootstrapPending = false,
  children,
}: InitialDataProviderProps) => {
  const { pathname } = useLocation();
  const [merged, setMerged] = useState<{
    source: InitialDataPayload;
    data: InitialDataPayload;
  }>();
  const data = merged?.source === initialData ? merged.data : initialData;
  const previousPathnameRef = useRef<string | null>(pathname);

  useEffect(() => {
    const previousPathname = previousPathnameRef.current;
    previousPathnameRef.current = pathname;

    if (
      !shouldLoadHomeCriticalData({
        newsCount: data.news.length,
        bootstrapScope: data.bootstrapScope,
        pathname,
        previousPathname,
      })
    ) {
      return;
    }

    let isCancelled = false;

    queryClient
      .fetchQuery({
        queryKey: queryKeys.home.critical,
        networkMode: "always",
        retry: false,
        queryFn: ({ signal }) => withDeadline(async (deadlineSignal) => {
          const { getRouteInitialData } = await import(
            "../../data/getRouteInitialData"
          );

          throwIfAborted(deadlineSignal);
          return getRouteInitialData(ROUTES.HOME, deadlineSignal);
        }, 10000, "La precarga de Home excedió el tiempo límite", signal),
        staleTime: HOME_CRITICAL_BACKGROUND_STALE_TIME,
      })
      .then((homeData) => {
        if (isCancelled) {
          return;
        }

        setMerged({
          source: initialData,
          data: mergeHomeCriticalIntoInitialData(initialData, homeData),
        });
      })
      .catch((error) => {
        if (isCancelled) {
          return;
        }

        reportError(error, {
          scope: "InitialDataProvider",
          action: "lazy_load_home_data",
        });
      });

    return () => {
      isCancelled = true;
    };
  }, [data.bootstrapScope, data.news.length, initialData, pathname]);

  return (
    <InitialDataContext.Provider
      value={{ initialData: data, isBootstrapPending }}
    >
      {children}
    </InitialDataContext.Provider>
  );
};
