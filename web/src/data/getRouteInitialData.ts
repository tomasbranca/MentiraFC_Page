import { getGalleryBySlug } from "./galleries";
import {
  createEmptyInitialData,
  getHomeCriticalData,
  getInitialData,
  type InitialDataPayload,
} from "./getInitialData";
import { getNewsBySlug } from "./news";
import { getPlayerBySlug } from "./players";
import { getStaffMemberBySlug } from "./staff";

import { reportError } from "../lib/errors/errorLogger";
import { ROUTES } from "../shared/routing";

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const extractSlugFromPathname = (
  pathname: string,
  routePattern: string
): string | null => {
  // Route constants generate concrete paths, so the dynamic slug segment is
  // converted to a local regex instead of duplicating route strings by hand.
  const matcher = new RegExp(
    `^${escapeRegex(routePattern).replace(
      escapeRegex(":slug"),
      "(?<slug>[^/]+)"
    )}/?$`
  );

  const match = pathname.match(matcher);
  const slug = match?.groups?.slug;

  return slug ?? null;
};

export const getRouteInitialData = async (
  pathname: string,
  signal?: AbortSignal,
): Promise<InitialDataPayload> => {
  const normalizedPathname =
    pathname === ROUTES.HOME ? pathname : pathname.replace(/\/+$/, "");
  const isDashboardPathname =
    normalizedPathname === ROUTES.DASHBOARD ||
    normalizedPathname.startsWith(`${ROUTES.DASHBOARD}/`);
  const isAdminPathname =
    normalizedPathname === ROUTES.ADMIN ||
    normalizedPathname.startsWith(`${ROUTES.ADMIN}/`);

  // Each route gets the smallest useful bootstrap payload; generic pages fall
  // back to the full dataset because they depend on shared widgets.
  if (
    normalizedPathname === ROUTES.LOGIN ||
    normalizedPathname === ROUTES.PASSWORD_RESET_REQUEST ||
    normalizedPathname === ROUTES.PASSWORD_RESET_UPDATE ||
    normalizedPathname === ROUTES.ACCOUNT ||
    isDashboardPathname ||
    isAdminPathname
  ) {
    return createEmptyInitialData();
  }

  if (normalizedPathname === ROUTES.HOME) {
    try {
      return await getHomeCriticalData(signal);
    } catch (error) {
      // Allow one retry for browser transport failures within the bootstrap budget.
      if (!(error instanceof TypeError) || signal?.aborted) throw error;
      reportError(error, {
        scope: "data:getRouteInitialData",
        action: "retry_home_transport",
      });
      return getHomeCriticalData(signal);
    }
  }

  if (normalizedPathname === ROUTES.NEWS) {
    return { ...createEmptyInitialData(), bootstrapScope: "news-list" };
  }

  if (normalizedPathname === ROUTES.GALLERY) {
    return { ...createEmptyInitialData(), bootstrapScope: "gallery-list" };
  }

  if (normalizedPathname === ROUTES.RECORD) {
    return { ...createEmptyInitialData(), bootstrapScope: "record-list" };
  }

  const newsSlug = extractSlugFromPathname(
    normalizedPathname,
    ROUTES.NEWS_DETAIL(":slug")
  );

  if (newsSlug) {
    return {
      ...createEmptyInitialData(),
      bootstrapScope: "news-detail",
      currentNewsDetail: {
        slug: newsSlug,
        newsItem: await getNewsBySlug(newsSlug, signal),
      },
    };
  }

  const gallerySlug = extractSlugFromPathname(
    normalizedPathname,
    ROUTES.GALLERY_DETAIL(":slug")
  );

  if (gallerySlug) {
    return {
      ...createEmptyInitialData(),
      bootstrapScope: "gallery-detail",
      currentGalleryDetail: {
        slug: gallerySlug,
        gallery: await getGalleryBySlug(gallerySlug, signal),
      },
    };
  }

  const staffSlug = extractSlugFromPathname(
    normalizedPathname,
    ROUTES.STAFF_DETAIL(":slug")
  );

  if (staffSlug) {
    return {
      ...createEmptyInitialData(),
      bootstrapScope: "staff-detail",
      currentStaffDetail: {
        slug: staffSlug,
        staffMember: await getStaffMemberBySlug(staffSlug, signal),
      },
    };
  }

  const playerSlug = extractSlugFromPathname(
    normalizedPathname,
    ROUTES.PLAYER_DETAIL(":slug")
  );

  if (playerSlug) {
    return {
      ...createEmptyInitialData(),
      bootstrapScope: "player-detail",
      currentPlayerDetail: {
        slug: playerSlug,
        player: await getPlayerBySlug(playerSlug, signal),
        year: new Date().getFullYear(),
      },
    };
  }

  return getInitialData(signal);
};
