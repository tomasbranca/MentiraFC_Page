import {
  getPlayers as fetchPlayers,
  getPlayerBySlug as fetchPlayerBySlug,
} from "./sanity/services/players.service";

import type { Player } from "../types/models";

export const getPlayers = async ({ signal }: { signal?: AbortSignal } = {}): Promise<Player[]> => fetchPlayers(signal);

export const getPlayerBySlug = async (slug: string, signal?: AbortSignal): Promise<Player | null> =>
  fetchPlayerBySlug(slug, signal);
