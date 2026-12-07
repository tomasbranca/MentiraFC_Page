import { throwIfAborted } from "../lib/withDeadline";
import { getAllGames, getLatestGame, getTournamentGames } from "./games";
import { getGoalEvents } from "./events";
import { getGalleries } from "./galleries";
import { getHomeCriticalData as fetchHomeCriticalData } from "./sanity/services/home.service";
import { getNews } from "./news";
import { getPlayers } from "./players";
import { getStaff } from "./staff";
import { getTeams } from "./teams";
import { getTournament } from "./tournament";
import { createEmptyInitialData, type InitialDataPayload } from "./initialDataPayload";
import { reportError } from "../lib/errors/errorLogger";

export {
  createBootstrapErrorPayload,
  createEmptyInitialData,
  type InitialDataPayload,
} from "./initialDataPayload";

export const getHomeCriticalData = async (
  signal?: AbortSignal,
): Promise<InitialDataPayload> => ({
  ...createEmptyInitialData(),
  ...await fetchHomeCriticalData(signal),
  bootstrapScope: "home-critical",
});

export const getInitialData = async (
  signal?: AbortSignal,
): Promise<InitialDataPayload> => {
  const payload = createEmptyInitialData();
  const requests = {
    news: getNews({ signal }),
    galleries: getGalleries({ signal }),
    players: getPlayers({ signal }),
    staff: getStaff({ signal }),
    games: getAllGames({ signal }),
    goalEvents: getGoalEvents({ year: new Date().getFullYear(), signal }),
    tournament: getTournament({ signal }),
    teams: getTeams({ signal }),
    tournamentGames: getTournamentGames({ signal }),
    latestGame: getLatestGame({ signal }),
  };

  const load = async <K extends keyof typeof requests>(key: K) => {
    try {
      const value = await requests[key];
      Object.assign(payload, { [key]: value });
      return true;
    } catch (error) {
      if (!signal?.aborted) {
        reportError(error, {
          scope: "data:getInitialData",
          action: "load_initial_dataset",
          dataset: key,
        });
      }
      return false;
    }
  };

  const loaded = await Promise.all(
    (Object.keys(requests) as Array<keyof typeof requests>).map(load),
  );
  throwIfAborted(signal);
  // Route queries remain responsible for missing datasets after a partial load.
  payload.bootstrapScope = loaded.every(Boolean) ? "full" : "empty";
  return payload;
};
