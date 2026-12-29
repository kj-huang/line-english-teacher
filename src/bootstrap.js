'use strict';

const { LineBotClient } = require('@line/bot-sdk');
const OpenAI = require('openai');
const { RateLimiterMemory } = require('rate-limiter-flexible');

const { createApp } = require('../app');
const { AudioStore } = require('./audioStore');
const { createEventHandler } = require('./eventHandler');
const { createLineGateway } = require('./line');
const media = require('./media');
const { createTextToSpeech } = require('./tts');
const { createTutor } = require('./tutor');

const SECONDS_PER_DAY = 86_400;
const OPENAI_TIMEOUT_MS = 60_000;

/**
 * Wires the real LINE / OpenAI clients into the app.
 * Returns the Express app and a `close()` that releases its resources.
 */
function createRuntime(config, { logger = console, requestLogFormat = false } = {}) {
  const audioStore = new AudioStore({ ttlMs: config.limits.audioTtlSeconds * 1000 });

  const handleEvent = createEventHandler({
    line: createLineGateway(
      LineBotClient.fromChannelAccessToken({ channelAccessToken: config.line.channelAccessToken }),
    ),
    tutor: createTutor({
      client: new OpenAI({ apiKey: config.openai.apiKey, timeout: OPENAI_TIMEOUT_MS }),
      chatModel: config.openai.chatModel,
      transcribeModel: config.openai.transcribeModel,
    }),
    tts: createTextToSpeech({ lang: 'en' }),
    media,
    audioStore,
    rateLimiter: new RateLimiterMemory({
      points: config.limits.requestsPerDay,
      duration: SECONDS_PER_DAY,
    }),
    publicBaseUrl: config.publicBaseUrl,
    ownerUserId: config.line.ownerUserId,
    maxAudioSeconds: config.limits.maxAudioSeconds,
    maxAudioBytes: config.limits.maxAudioBytes,
    logger,
  });

  const app = createApp({
    channelSecret: config.line.channelSecret,
    handleEvent,
    audioStore,
    requestLogFormat,
    logger,
  });

  return { app, close: () => audioStore.close() };
}

module.exports = { createRuntime };
