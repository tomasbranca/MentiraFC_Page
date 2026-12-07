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
};

const LatestNews = ({ news = [] }: LatestNewsProps) => {
  if (!news.length) return null;

  const { carouselNews, otherNews } = splitNews(news);

  return (
    <section className="bg-violet-900 text-violet-50">
      {/* Carousel */}
      <div className="pt-2 px-0 sm:px-2">
        <Carousel items={carouselNews} />
      </div>

      <Suspense fallback={<MoreNewsSkeleton />}>
        <ErrorBoundary fallback={null}>
          <MoreNews news={otherNews} />
        </ErrorBoundary>
      </Suspense>
    </section>
  );
};

export default LatestNews;
