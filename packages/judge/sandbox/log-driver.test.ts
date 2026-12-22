// Review of #63 (D22): Grafana Alloy reads every container's json-file log on the VM. A sandbox
// must not write one, or a student's program could print a line that looks like an API log and
// have it shipped to Grafana. The judge reads the output through `docker start --attach`, which
// needs no log driver.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { judge } from '../src/index.js';

const exec = promisify(execFile);
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it('a sandbox keeps no Docker log of what the program prints, and the judge still reads it', async () => {
  const image = process.env.JUDGE_IMAGE;
  if (!image) throw new Error('JUDGE_IMAGE must name the locally built sandbox image.');
  const forged = '{\\"service\\":\\"api\\",\\"level\\":\\"error\\",\\"msg\\":\\"forged\\"}';
  const judging = judge({
    image,
    source: [
      '#include <chrono>',
      '#include <iostream>',
      '#include <thread>',
      'int main() {',
      `  std::cout << "${forged}" << std::endl;`,
      '  std::this_thread::sleep_for(std::chrono::milliseconds(1500));',
      '}',
      '',
    ].join('\n'),
    cases: [{ input: '', expectedOutput: '{"service":"api","level":"error","msg":"forged"}\n' }],
    cpuSeconds: 1,
    memoryMb: 256,
  });

  // While it runs: the log driver of every sandbox on this host.
  const drivers = new Set<string>();
  let done = false;
  void judging.finally(() => (done = true)).catch(() => undefined);
  while (!done) {
    const { stdout } = await exec('docker', [
      'ps',
      '--all',
      '--quiet',
      '--filter',
      'label=leetkob.sandbox=true',
    ]);
    for (const id of stdout.split('\n').filter(Boolean)) {
      const inspected = await exec('docker', [
        'inspect',
        '--format',
        '{{.HostConfig.LogConfig.Type}}',
        id,
      ]).catch(() => undefined); // removed between the two commands
      if (inspected) drivers.add(inspected.stdout.trim());
    }
    await delay(100);
  }

  expect([...drivers]).toEqual(['none']);
  expect((await judging).status).toBe('AC');
}, 60000);
