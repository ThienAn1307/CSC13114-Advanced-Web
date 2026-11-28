import { Buffer } from 'node:buffer';
import process from 'node:process';
import { runContainer } from '../src/docker.ts';

await runContainer({
  image: process.argv[2],
  phase: 'test',
  script: 'sleep 60',
  input: Buffer.alloc(0),
  memoryMb: 256,
  cpuSeconds: 1,
  wallMs: 1000,
  outputLimit: 1024,
  onContainer: (id) => process.stdout.write(`${id}\n`),
});
