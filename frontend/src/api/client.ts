export class ApiRequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Thin typed wrapper around fetch: JSON in/out, cookies included, errors normalised. */
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  });

  if (!res.ok) {
    let message = res.statusText || 'Request failed';
    try {
      const data = (await res.json()) as { error?: string; details?: string[] };
      message = data.details?.length ? data.details.join('; ') : (data.error ?? message);
    } catch {
      /* non-JSON error body */
    }
    throw new ApiRequestError(res.status, message);
  }
  return (await res.json()) as T;
}

export const getErrorMessage = (err: unknown): string =>
  err instanceof Error ? err.message : 'Something went wrong';
