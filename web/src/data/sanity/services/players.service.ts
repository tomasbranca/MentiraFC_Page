import {
  PLAYERS_QUERY,
  PLAYER_BY_SLUG_OR_ID_QUERY,
} from "../queries/players.queries";

import { adaptPlayers, adaptPlayer } from "../adapters/players.adapter";
import { normalizeSanitySlugOrPublicIdParam } from "../requestParams";
import { fetchSanityQuery } from "../sanityFetch";
import type { Player } from "../../../types/models";

export const getPlayers = async (signal?: AbortSignal): Promise<Player[]> => {
  const data = await fetchSanityQuery(PLAYERS_QUERY, { signal });
  return adaptPlayers(data);
};

export const getPlayerBySlug = async (slug: string, signal?: AbortSignal): Promise<Player | null> => {
  const normalizedSlug = normalizeSanitySlugOrPublicIdParam(slug);

  if (!normalizedSlug) {
    return null;
  }

  const data = await fetchSanityQuery(PLAYER_BY_SLUG_OR_ID_QUERY, {
    signal,
    params: { slug: normalizedSlug },
  });
  return adaptPlayer(data);
};
