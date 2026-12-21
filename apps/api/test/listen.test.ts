import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { FETCH_REFUSED_PORTS, listenForFetch } from './listen.js';

const server = createServer((_request, response) => response.end('ok'));

afterEach(async () => {
  if (server.listening) await new Promise((resolve) => server.close(resolve));
});

/** The shape of a Nest app that listenForFetch needs, over a plain node server. */
const app = {
  listen: (port: number, host: string) =>
    new Promise<void>((resolve) => server.listen(port, host, resolve)),
  getHttpServer: () => server,
};

it("Node's fetch refuses every port on the list", async () => {
  for (const port of FETCH_REFUSED_PORTS) {
    const failure = await fetch(`http://127.0.0.1:${port}/`).then(
      () => null,
      (error: unknown) => error,
    );
    expect((failure as { cause?: Error } | null)?.cause?.message, `port ${port}`).toBe('bad port');
  }
});

it('a server handed a port fetch refuses listens again on another one', async () => {
  // Windows may hand out ports from 1024 up, where fetch refuses some (2049, 6000, 10080...).
  let first: number | undefined;
  const refused = (port: number) => {
    first ??= port;
    return port === first;
  };

  await listenForFetch(app, refused);

  const { port } = server.address() as AddressInfo;
  expect(port).not.toBe(first);
  expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe('ok');
});
