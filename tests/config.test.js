'use strict';

const { loadConfig, configWarnings } = require('../src/config');

const VALID_ENV = {
  LINE_CHANNEL_ACCESS_TOKEN: 'token',
  LINE_CHANNEL_SECRET: 'secret',
  OPENAI_API_KEY: 'sk-test',
  WEB_HOST: 'https://bot.example.com/',
};

describe('loadConfig', () => {
  it('reads the environment and applies defaults', () => {
    const config = loadConfig(VALID_ENV);

    expect(config.publicBaseUrl).toBe('https://bot.example.com');
    expect(config.line.ownerUserId).toBeNull();
    expect(config.openai.chatModel).toBe('gpt-3.5-turbo');
    expect(config.limits.requestsPerDay).toBe(1);
    expect(configWarnings(config)).toEqual([]);
  });

  it('names every missing required variable', () => {
    expect(() => loadConfig({ WEB_HOST: 'https://bot.example.com' })).toThrow(
      'LINE_CHANNEL_ACCESS_TOKEN, LINE_CHANNEL_SECRET, OPENAI_API_KEY',
    );
  });

  it('rejects an empty channel secret', () => {
    expect(() => loadConfig({ ...VALID_ENV, LINE_CHANNEL_SECRET: '' })).toThrow('LINE_CHANNEL_SECRET');
  });

  it('rejects a WEB_HOST that is not a URL', () => {
    expect(() => loadConfig({ ...VALID_ENV, WEB_HOST: 'bot.example.com' })).toThrow('WEB_HOST');
  });

  it('warns about a plain-HTTP WEB_HOST', () => {
    const config = loadConfig({ ...VALID_ENV, WEB_HOST: 'http://bot.example.com' });
    expect(configWarnings(config)).toHaveLength(1);
  });

  it('validates numeric limits', () => {
    expect(loadConfig({ ...VALID_ENV, DAILY_REQUEST_LIMIT: '5' }).limits.requestsPerDay).toBe(5);
    expect(() => loadConfig({ ...VALID_ENV, DAILY_REQUEST_LIMIT: '0' })).toThrow('DAILY_REQUEST_LIMIT');
    expect(() => loadConfig({ ...VALID_ENV, MAX_AUDIO_SECONDS: 'lots' })).toThrow('MAX_AUDIO_SECONDS');
  });
});
