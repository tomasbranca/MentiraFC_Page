import { Suspense } from "react";
import ErrorBoundary from "../../../components/errors/ErrorBoundary";
import { lazyWithReload } from "../../../../lib/lazyWithReload";
import { MoreNewsSkeleton } from "../../../components/Skeletons/SectionSkeletons";

import Carousel from "./Carousel/Carousel";
import { splitNews } from "./latestNews.utils";
import type { NewsItem } from "../../../../types/models";

const MoreNews = lazyWithReload(() => import("./MoreNews"), { reload: false });

type LatestNewsProps = {
  news?: NewsItem[];
  loading?: boolean;
};

const LatestNews = ({ news = [], loading = false }: LatestNewsProps) => {
  if (!news.length && !loading) return null;

  const { carouselNews, otherNews } = splitNews(news);

  return (
    <section className="bg-violet-900 text-violet-50">
      <div className="pt-2 px-0 sm:px-2">
        {carouselNews.length > 0 ? (
          <Carousel items={carouselNews} />
        ) : (
          <div className="carousel-wrapper grid w-full place-items-center bg-linear-to-br from-violet-950 via-violet-950 to-violet-900">
            <p role="status" className="flex items-center gap-2 font-medium text-violet-100">
              <span
                aria-hidden="true"
                className="size-3.5 rounded-full border-2 border-violet-200/30 border-t-violet-100 motion-safe:animate-spin"
              />
              Cargando noticias…
            </p>
          </div>
        )}
      </div>

      {otherNews.length > 0 && (
        <Suspense fallback={<MoreNewsSkeleton count={otherNews.length} />}>
          <ErrorBoundary fallback={null}>
            <MoreNews news={otherNews} />
          </ErrorBoundary>
        </Suspense>
      )}
    </section>
  );
};

export default LatestNews;
