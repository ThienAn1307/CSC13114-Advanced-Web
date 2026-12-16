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
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...extra,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    if (response.status === 401 && token) notifyUnauthorized(token);
    const problem = (await response.json().catch(() => ({}))) as {
      title?: unknown;
      detail?: unknown;
    };
    throw new ApiError(
      response.status,
      typeof problem?.title === 'string' ? problem.title : '',
      typeof problem?.detail === 'string' ? problem.detail : '',
    );
  }
  return response.json() as Promise<T>;
}
