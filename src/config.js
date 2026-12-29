'use strict';

const REQUIRED = [
  'LINE_CHANNEL_ACCESS_TOKEN',
  'LINE_CHANNEL_SECRET',
  'OPENAI_API_KEY',
  'WEB_HOST',
];

function positiveInt(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

/**
 * Reads and validates configuration from the environment.
 * Throws when a required value is missing so the server never starts in a
 * state where, for example, webhook signatures cannot be checked.
 */
function loadConfig(env = process.env) {
  const missing = REQUIRED.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  let publicUrl;
  try {
    publicUrl = new URL(env.WEB_HOST);
  } catch {
    throw new Error('WEB_HOST must be an absolute URL, e.g. https://bot.example.com');
  }
  if (!['http:', 'https:'].includes(publicUrl.protocol)) {
    throw new Error('WEB_HOST must be an http(s) URL');
  }

  return Object.freeze({
    port: env.PORT || '3000',
    // LINE only downloads audio over HTTPS; see warnings() below.
    publicBaseUrl: env.WEB_HOST.replace(/\/+$/, ''),
    line: Object.freeze({
      channelAccessToken: env.LINE_CHANNEL_ACCESS_TOKEN,
      channelSecret: env.LINE_CHANNEL_SECRET,
      // This LINE user is exempt from the daily limit.
      ownerUserId: env.MY_ACCOUNT || null,
    }),
    openai: Object.freeze({
      apiKey: env.OPENAI_API_KEY,
      chatModel: env.OPENAI_CHAT_MODEL || 'gpt-3.5-turbo',
      transcribeModel: env.OPENAI_TRANSCRIBE_MODEL || 'whisper-1',
    }),
    limits: Object.freeze({
      requestsPerDay: positiveInt(env, 'DAILY_REQUEST_LIMIT', 1),
      maxAudioSeconds: positiveInt(env, 'MAX_AUDIO_SECONDS', 300),
      maxAudioBytes: positiveInt(env, 'MAX_AUDIO_BYTES', 20 * 1024 * 1024),
      audioTtlSeconds: positiveInt(env, 'AUDIO_TTL_SECONDS', 600),
    }),
  });
}

function configWarnings(config) {
  const warnings = [];
  if (!config.publicBaseUrl.startsWith('https://')) {
    warnings.push('WEB_HOST is not HTTPS; LINE will refuse to play the audio replies.');
  }
  return warnings;
}

module.exports = { loadConfig, configWarnings };
