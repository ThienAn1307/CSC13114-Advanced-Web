import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import type { Request, Response } from 'express';
import type { Logger } from '../../../packages/telemetry/src/logger.js';
import { stopTracing } from '../../../packages/telemetry/src/tracing.js';
import { createApp } from './app.js';
import type { ApiDependencies } from './app.module.js';
import { validateConfig } from './config.js';
import type { SubmissionData, SubmissionQueue } from './submissions/submission-data.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The route pattern Express matched, such as `/v1/submissions/:id`; undefined when none did. */
function routeOf(request: Request): string | undefined {
  const route = request.route as { path?: unknown } | undefined;
  return typeof route?.path === 'string' ? `${request.baseUrl ?? ''}${route.path}` : undefined;
}

/** The submission a request is about: from the route, else from the Location of a 202. */
function submissionIdOf(request: Request, response: Response): string | undefined {
  const fromRoute = routeOf(request) === '/v1/submissions/:id' ? request.params?.id : undefined;
  if (typeof fromRoute === 'string') {
    return UUID.test(fromRoute) ? fromRoute.toLowerCase() : undefined;
  }
  const location = response.getHeader('location');
  const id = typeof location === 'string' ? /^\/v1\/submissions\/([^/]+)$/.exec(location)?.[1] : '';
  return id && UUID.test(id) ? id : undefined;
}

/**
 * One line per request (A6): method, route pattern, status, ms and the submission id when there is
 * one. Never the path as sent, the query, a header or the body: they can hold an email, a name or a
 * token. A path that matched no route is logged as `unmatched`.
 */
export function logRequests(app: INestApplication, log: Logger): void {
  // On the HTTP server, not as Express middleware: app.ts answers a 413 or a 415 before any
  // middleware added here would run. Express works on the same request and response objects, so
  // by the time the answer is sent they carry the matched route.
  const server = app.getHttpServer() as Server;
  server.on('request', (request: Request, response: Response) => {
    const started = performance.now();
    let written = false;
    const write = () => {
      if (written) return;
      written = true;
      log.info('request', {
        method: request.method,
        route: routeOf(request) ?? 'unmatched',
        // The client left before the answer was complete: the status was never delivered.
        status: response.writableFinished ? response.statusCode : 'aborted',
        ms: Math.round(performance.now() - started),
        submissionId: submissionIdOf(request, response),
      });
    };
    // `finish` when the answer was sent, `close` when the client left first.
    response.once('finish', write);
    response.once('close', write);
  });
}

/**
 * Close, then send the spans and metrics still in memory (A7), and return the exit code. A step
 * that fails is logged by a fixed code, never by the error's text (A6), and the next step still
 * runs: spans of the last requests are worth sending even if a connection would not close.
 */
export async function shutdown(
  close: () => Promise<unknown>,
  flush: () => Promise<unknown>,
  log?: Logger,
): Promise<number> {
  let code = 0;
  for (const [cause, step] of [
    ['close', close],
    ['flush', flush],
  ] as const) {
    try {
      await step();
    } catch {
      log?.error('shutdown-failed', { cause });
      code = 1;
    }
  }
  return code;
}

/**
 * On SIGTERM or SIGINT: close Nest, which runs the same hooks as its own shutdown hooks would, then
 * flush, then exit. Nest's `enableShutdownHooks()` ends by signalling the process again, which
 * leaves no moment to flush after the last request.
 */
function stopOnSignal(app: INestApplication, log?: Logger): void {
  let stopping = false;
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      if (stopping) return;
      stopping = true;
      void shutdown(() => app.close(), stopTracing, log).then((code) => process.exit(code));
    });
  }
}

/** Y's composition root supplies the database adapter; tests supply fakes. */
export async function bootstrap(
  data: SubmissionData,
  queue: SubmissionQueue,
  services: Omit<ApiDependencies, 'config' | 'data' | 'queue'> = {},
  log?: Logger,
): Promise<void> {
  const config = validateConfig(process.env);
  const app = await createApp({
    config,
    data,
    queue,
    ...services,
    ...(log ? { log } : {}),
  });
  if (log) logRequests(app, log);
  stopOnSignal(app, log);
  await app.listen(config.port);
}
