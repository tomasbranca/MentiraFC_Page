import {
  getGameById as fetchGameById,
  getLatestGame as fetchLatestGame,
  getFinishedGames as fetchFinishedGames,
  getGamesPage as fetchGamesPage,
  getFinishedTournamentGames as fetchFinishedTournamentGames,
  type GamesPageSortBy,
} from "./sanity/services/games.service";

import type { PaginatedResult } from "../../shared/pagination";
import type { SanityPageOptions } from "./sanity/pagination";
import type { Game, GameListItem } from "../types/models";

export const getLatestGame = async ({ signal }: { signal?: AbortSignal } = {}): Promise<Game | null> =>
  fetchLatestGame(signal);

// "All games" in this project currently means finished games feed.
export const getAllGames = async ({ signal }: { signal?: AbortSignal } = {}): Promise<Game[]> => fetchFinishedGames(signal);

export const getGamesPage = async (
  options?: SanityPageOptions<GamesPageSortBy>
): Promise<PaginatedResult<GameListItem>> => fetchGamesPage(options);

export const getGameById = async (id: string): Promise<Game | null> =>
  fetchGameById(id);

export const getTournamentGames = async ({ signal }: { signal?: AbortSignal } = {}): Promise<Game[]> =>
  fetchFinishedTournamentGames(signal);
