// Tests only: log records go to memory instead of OTLP.
import { logs } from '@opentelemetry/api';
import {
  InMemoryLogRecordExporter,
  LoggerProvider,
  SimpleLogRecordProcessor,
} from '@opentelemetry/sdk-logs';
import type { ReadableLogRecord } from '@opentelemetry/sdk-logs';

export interface MemoryLogs {
  /** Every record emitted so far, oldest first. */
  records(): ReadableLogRecord[];
  stop(): Promise<void>;
}

export function memoryLogs(): MemoryLogs {
  logs.disable();
  const exporter = new InMemoryLogRecordExporter();
  const provider = new LoggerProvider({
    processors: [new SimpleLogRecordProcessor({ exporter })],
  });
  logs.setGlobalLoggerProvider(provider);
  return {
    records: () => exporter.getFinishedLogRecords(),
    async stop() {
      await provider.shutdown();
      logs.disable();
    },
  };
}
