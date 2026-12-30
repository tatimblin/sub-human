// The API client the services share.
export const BASE_URL = process.env.API_URL ?? 'http://localhost:3000';
/** Each request gives up after this long. */
export const REQUEST_TIMEOUT_MS = 7500;
export const RETRIES = 2;

export async function get(path: string): Promise<Response> {
  return fetch(new URL(path, BASE_URL), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}
