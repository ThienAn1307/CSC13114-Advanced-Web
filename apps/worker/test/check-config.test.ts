import { describe, expect, it } from 'vitest';
import { checkConfig } from '../src/check-config.js';

const ENV = {
  DATABASE_URL: 'postgresql://postgres@localhost:5432/leetkob',
  GEMINI_API_KEY: 'fake-key',
};

describe('checkConfig', () => {
  it('reads the key, with the model of D8 and a cap by default', () => {
    expect(checkConfig(ENV)).toEqual({
      databaseUrl: ENV.DATABASE_URL,
      gemini: { apiKey: 'fake-key', model: 'gemini-3.5-flash-lite' },
      maxCallsPerLab: 200,
      maxCallsPerDay: 160,
    });
  });

  it('needs no key with MODEL_OFF=1, and then ignores one', () => {
    expect(checkConfig({ ...ENV, MODEL_OFF: '1' }).gemini).toBeNull();
    expect(checkConfig({ DATABASE_URL: ENV.DATABASE_URL, MODEL_OFF: '1' }).gemini).toBeNull();
  });

  it('refuses to start without a key', () => {
    expect(() => checkConfig({ ...ENV, GEMINI_API_KEY: '' })).toThrow('GEMINI_API_KEY');
  });

  // fetch repeats a header value it cannot send in its error text, and the call log keeps that text.
  it.each(['fake key', 'fake\nkey', 'fake\tkey', 'fake\u0000key', 'kh\u00f3a', 'fake\u007fkey'])(
    'refuses a key that cannot be sent as a header, without repeating it: %j',
    (apiKey) => {
      let message = '';
      try {
        checkConfig({ ...ENV, GEMINI_API_KEY: apiKey });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain('GEMINI_API_KEY');
      expect(message).not.toContain(apiKey);
      expect(message).not.toContain('fake');
    },
  );

  it('takes a key with spaces around it, as a copied key often has', () => {
    expect(checkConfig({ ...ENV, GEMINI_API_KEY: ' fake-key\n' }).gemini?.apiKey).toBe('fake-key');
  });

  it('turns the model on when MODEL_OFF is not set or is empty, as compose passes it', () => {
    expect(checkConfig({ ...ENV, MODEL_OFF: '' }).gemini).not.toBeNull();
    expect(checkConfig(ENV).gemini).not.toBeNull();
  });

  // `MODEL_OFF=true` must not quietly run with the model on.
  it.each(['0', 'true', 'yes', 'off', ' 1', '11'])('refuses MODEL_OFF=%j', (value) => {
    expect(() => checkConfig({ ...ENV, MODEL_OFF: value })).toThrow('MODEL_OFF');
    expect(() => checkConfig({ DATABASE_URL: ENV.DATABASE_URL, MODEL_OFF: value })).toThrow(
      'MODEL_OFF',
    );
  });

  it.each(['gemini 3', 'a/b', '../x', 'm?key=1'])('refuses the model name %j', (model) => {
    expect(() => checkConfig({ ...ENV, GEMINI_MODEL: model })).toThrow('GEMINI_MODEL');
  });

  // D12: the process that holds the key has no access to Docker.
  it('refuses to start with DOCKER_HOST set', () => {
    expect(() => checkConfig({ ...ENV, DOCKER_HOST: 'unix:///x' })).toThrow('DOCKER_HOST');
  });

  it.each(['0', '-1', '1.5', 'many', ''])('refuses the cap %j', (cap) => {
    expect(() => checkConfig({ ...ENV, MAX_MODEL_CALLS_PER_LAB: cap })).toThrow(
      'MAX_MODEL_CALLS_PER_LAB',
    );
  });

  it.each(['0', '-1', '1.5', 'many', ''])('refuses the cap of the deployment %j', (cap) => {
    expect(() => checkConfig({ ...ENV, MAX_MODEL_CALLS_PER_DAY: cap })).toThrow(
      'MAX_MODEL_CALLS_PER_DAY',
    );
  });

  it('reads the cap of the deployment', () => {
    expect(checkConfig({ ...ENV, MAX_MODEL_CALLS_PER_DAY: '40' }).maxCallsPerDay).toBe(40);
  });

  it('reads the cap', () => {
    expect(checkConfig({ ...ENV, MAX_MODEL_CALLS_PER_LAB: '40' }).maxCallsPerLab).toBe(40);
  });
});
