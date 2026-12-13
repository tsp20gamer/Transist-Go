import { mark } from "../performance/marks";
import { TransitGoClient, TransitGoApiError } from "../../../shared/client";
import { onlineManager } from "@tanstack/react-query";
import { cacheStatic, readCache } from "../storage/store";
export { TransitGoClient, TransitGoApiError };

// The managed timetable is public and read-only. Never forward private pilot
// credentials there, and tell Runtime when ordinary requests lose the server.
export class CloudScheduleClient extends TransitGoClient {
  constructor(base: string, private onUnavailable?: () => void, request: typeof fetch = fetch, timeoutMs = 10000) {
    super(base, null, request, timeoutMs);
  }
  override async request<T>(path: string, signal?: AbortSignal): Promise<T> {
    try { return await super.request<T>(path, signal); }
    catch (error) {
      const err = error as TransitGoApiError;
      if (!signal?.aborted && (!err.status || err.status === 429 || err.status >= 500 ||
          ['capabilities','config'].includes(path))) this.onUnavailable?.();
      throw error;
    }
  }
}
export async function staticRequest<T extends object>(
  key: string,
  request: () => Promise<T>,
  signal?: AbortSignal,
  localSource = false,
  sourceKey?: string,
): Promise<T & { offline_reference?: boolean; cache_saved_at?: number }> {
  if (localSource) {
    if (signal?.aborted) throw Error("Request cancelled.");
    const result = await request();
    if (signal?.aborted) throw Error("Request cancelled.");
    const label=result as { demo_reference?: boolean; offline_reference?: boolean };
    if (!label.demo_reference && !label.offline_reference) throw Error("Expected an explicitly labelled offline response.");
    return result; // Never read or write normal network caches for bundled data.
  }
  const cacheKey=sourceKey?key+"::"+sourceKey:key;
  try {
    if (!onlineManager.isOnline())
      throw Error("Offline. No network request was made.");
    const result = await request();
    mark("transport_response");
    if (signal?.aborted) throw Error("Request cancelled.");
    if(!(result as {demo_reference?:boolean}).demo_reference)await cacheStatic(cacheKey, result).catch(() => {});
    return result;
  } catch (e) {
    if (
      signal?.aborted ||
      ["incompatible_api", "invalid_response"].includes(
        (e as TransitGoApiError).code,
      )
    )
      throw e;
    const status = (e as TransitGoApiError).status;
    if (status && ![500, 502, 503, 504].includes(status)) throw e;
    const cached = await readCache(cacheKey);
    if (cached)
      return {
        ...(cached.data as T),
        offline_reference: true,
        cache_saved_at: cached.savedAt,
      };
    throw e;
  }
}
