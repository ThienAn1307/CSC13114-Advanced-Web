// Tests only: metrics are read on demand instead of exported over OTLP.
import { metrics } from '@opentelemetry/api';
import type { Attributes } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';

class OnDemandReader extends MetricReader {
  protected onForceFlush(): Promise<void> {
    return Promise.resolve();
  }
  protected onShutdown(): Promise<void> {
    return Promise.resolve();
  }
}

export interface Point {
  name: string;
  attributes: Attributes;
  /** A counter's or gauge's value; for a histogram, the number of values recorded. */
  value: number;
  /** For a histogram: the sum of the values recorded. */
  sum?: number;
  /** For a histogram: its upper bounds (`le`), and how many values fell at or under each. */
  buckets?: { le: number; count: number }[];
}

export interface MemoryMetrics {
  /** Every data point now, after running the observable callbacks. */
  points(): Promise<Point[]>;
  /** The points of one metric. */
  named(name: string): Promise<Point[]>;
  stop(): Promise<void>;
}

/** As Prometheus stores a histogram: each bucket counts every value at or under its bound. */
function cumulative(buckets: { boundaries: number[]; counts: number[] }) {
  let count = 0;
  return buckets.boundaries.map((le, index) => {
    count += buckets.counts[index] ?? 0;
    return { le, count };
  });
}

export function memoryMetrics(): MemoryMetrics {
  metrics.disable();
  const reader = new OnDemandReader();
  const provider = new MeterProvider({ readers: [reader] });
  metrics.setGlobalMeterProvider(provider);
  const points = async (): Promise<Point[]> => {
    const { resourceMetrics } = await reader.collect();
    return resourceMetrics.scopeMetrics.flatMap((scope) =>
      scope.metrics.flatMap((metric) =>
        metric.dataPoints.map((point) => {
          const value = point.value as
            | number
            | {
                count: number;
                sum?: number;
                buckets: { boundaries: number[]; counts: number[] };
              };
          return typeof value === 'number'
            ? { name: metric.descriptor.name, attributes: point.attributes, value }
            : {
                name: metric.descriptor.name,
                attributes: point.attributes,
                value: value.count,
                sum: value.sum,
                buckets: cumulative(value.buckets),
              };
        }),
      ),
    );
  };
  return {
    points,
    named: async (name) => (await points()).filter((point) => point.name === name),
    async stop() {
      await provider.shutdown();
      metrics.disable();
    },
  };
}
