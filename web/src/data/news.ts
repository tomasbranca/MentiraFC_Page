import {
  getNews as fetchNews,
  getNewsPage as fetchNewsPage,
  getNewsBySlug as fetchNewsBySlug,
  getSuggestedNews as fetchSuggestedNews,
  type NewsPageSortBy,
} from "./sanity/services/news.service";

import type { PaginatedResult } from "../../shared/pagination";
import type { SanityPageOptions } from "./sanity/pagination";
import type { NewsItem, NewsListItem } from "../types/models";

export const getNews = async ({ signal }: { signal?: AbortSignal } = {}): Promise<NewsItem[]> => fetchNews(signal);

export const getNewsPage = async (
  options?: SanityPageOptions<NewsPageSortBy>
): Promise<PaginatedResult<NewsListItem>> => fetchNewsPage(options);

export const getNewsBySlug = async (slug: string, signal?: AbortSignal): Promise<NewsItem | null> =>
  fetchNewsBySlug(slug, signal);

export const getSuggestedNews = async (
  currentSlug: string
): Promise<NewsItem[]> => fetchSuggestedNews(currentSlug);
