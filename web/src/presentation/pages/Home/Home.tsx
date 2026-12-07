import { Suspense } from "react";
import Game from "../../features/main/Game/Game";
import LatestNews from "../../features/main/LatestNews/LatestNews";
import ErrorFallback from "../../components/errors/ErrorFallback";
import ErrorBoundary from "../../components/errors/ErrorBoundary";
import { useGame } from "../../context/useGame";
import { lazyWithReload } from "../../../lib/lazyWithReload";
import {
  MoreNewsSkeleton,
  TableWidgetSkeleton,
  TopScorersSkeleton,
} from "../../components/Skeletons/SectionSkeletons";
import { useHomeData } from "./hooks/useHomeData";

const TopScorers = lazyWithReload(
  () => import("../../features/main/TopScorers/TopScorers"),
  { reload: false }
);
const TableWidget = lazyWithReload(
  () => import("../../features/main/TableWidget/TableWidget"),
  { reload: false }
);

const Home = () => {
  const { game, loading: gameLoading } = useGame();
  const {
    news, topScorers, tournament, isDeferredHomeLoading,
    isCriticalLoading, hasCriticalError, retryCritical,
  } = useHomeData();

  const hasDeferredHomeSections =
    topScorers.some((player) => player.goals > 0) || Boolean(tournament);
  const showDeferredHomeGrid =
    isDeferredHomeLoading || hasDeferredHomeSections;

  return (
    <>
      <div className="bg-violet-900 text-violet-50">
        {hasCriticalError && news.length === 0 ? (
          <ErrorFallback title="No pudimos cargar las noticias" onRetry={retryCritical} />
        ) : isCriticalLoading && news.length === 0 ? (
          <MoreNewsSkeleton />
        ) : (
          <LatestNews news={news} />
        )}
      </div>

      <Game game={game} loading={gameLoading} />

      {showDeferredHomeGrid && (
        <div className="relative grid grid-cols-1 xl:grid-cols-3">
          {isDeferredHomeLoading ? (
            <>
              <TopScorersSkeleton />
              <TableWidgetSkeleton />
            </>
          ) : (
            <>
              <Suspense fallback={<TopScorersSkeleton />}>
                <ErrorBoundary fallback={null}>
                  <TopScorers players={topScorers} />
                </ErrorBoundary>
              </Suspense>
              <Suspense fallback={<TableWidgetSkeleton />}>
                <ErrorBoundary fallback={null}>
                  <TableWidget table={tournament} />
                </ErrorBoundary>
              </Suspense>
            </>
          )}
        </div>
      )}
    </>
  );
};

export default Home;
