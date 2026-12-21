import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Ports the Fetch standard calls "bad" (https://fetch.spec.whatwg.org/#bad-port). Node's fetch
 * refuses them before connecting; listen.test.ts checks every one against Node.
 */
export const FETCH_REFUSED_PORTS: ReadonlySet<number> = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102,
  103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465,
  512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993,
  995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668,
  6669, 6679, 6697, 10080,
]);

const ATTEMPTS = 20;

interface Listening {
  listen(port: number, host: string): Promise<unknown>;
  getHttpServer(): Server;
}

/**
 * Starts the app on a free local port that the tests' fetch will accept. Windows may hand out
 * ports from 1024 up, so listen(0) alone sometimes lands on one fetch refuses.
 */
export async function listenForFetch(
  app: Listening,
  refused: (port: number) => boolean = (port) => FETCH_REFUSED_PORTS.has(port),
): Promise<void> {
  await app.listen(0, '127.0.0.1');
  const server = app.getHttpServer();
  for (let attempt = 1; refused((server.address() as AddressInfo).port); attempt++) {
    if (attempt === ATTEMPTS) throw new Error(`No port fetch accepts after ${ATTEMPTS} tries.`);
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
  }
}
