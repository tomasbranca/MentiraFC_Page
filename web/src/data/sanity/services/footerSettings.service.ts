import type { FooterSettings } from "../../../types/models";
import { reportError } from "../../../lib/errors/errorLogger";
import { adaptFooterSettings } from "../adapters/footerSettings.adapter";
import { sanityFreshClient } from "../client";
import { FOOTER_SETTINGS_QUERY } from "../queries/footerSettings.queries";
import { fetchSanityQuery } from "../sanityFetch";

export const getFooterSettings = async ({
  signal,
}: { signal?: AbortSignal } = {}): Promise<FooterSettings> => {
  try {
    const data = await fetchSanityQuery(FOOTER_SETTINGS_QUERY, {
      client: sanityFreshClient,
      signal,
      timeoutMs: 4000,
    });

    return adaptFooterSettings(data);
  } catch (error) {
    if (signal?.aborted) throw error;
    reportError(error, {
      scope: "data:footerSettings",
      action: "load_footer_settings",
    });

    throw error;
  }
};
