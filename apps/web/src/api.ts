import { notifyUnauthorized } from './session.js';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly title: string,
    readonly detail: string,
  ) {
    super(detail || title || 'The request could not be completed.');
  }
}

export async function request<T>(
  path: string,
  token?: string,
  body?: unknown,
  extra?: Record<string, string>,
): Promise<T> {
  const unreachable = 'Cannot reach the server. Try again in a few minutes.';
  let response: Response;
  try {
    response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...extra,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, unreachable, '');
  }
  if (!response.ok) {
    if (response.status === 401 && token) notifyUnauthorized(token);
    const contentType = response.headers?.get('content-type') ?? '';
    if (response.status >= 500 && !contentType.includes('application/problem+json'))
      throw new ApiError(response.status, unreachable, '');
    const problem = (await response.json().catch(() => ({}))) as {
      title?: unknown;
      detail?: unknown;
      errors?: unknown;
    } | null;
    const details = Array.isArray(problem?.errors)
      ? (problem.errors as unknown[]).flatMap((value) => {
          if (typeof value !== 'object' || value === null || !('detail' in value)) return [];
          return typeof value.detail === 'string' ? [value.detail] : [];
        })
      : [];
    const detail = [typeof problem?.detail === 'string' ? problem.detail : '', ...details]
      .filter(Boolean)
      .join(' ');
    throw new ApiError(
      response.status,
      typeof problem?.title === 'string' ? problem.title : '',
      detail,
    );
  }
  return response.json() as Promise<T>;
}
