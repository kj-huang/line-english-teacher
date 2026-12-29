'use strict';

const crypto = require('node:crypto');

const { createApp } = require('../app');
const { AudioStore } = require('../src/audioStore');

const CHANNEL_SECRET = 'test-channel-secret';

function sign(body, secret = CHANNEL_SECRET) {
  return crypto.createHmac('sha256', secret).update(body).digest('base64');
}

/** An app wired with fakes; remember to `await audioStore.close()` afterwards. */
function buildTestApp(overrides = {}) {
  const audioStore = overrides.audioStore || new AudioStore({ ttlMs: 60_000 });
  const handleEvent = overrides.handleEvent || jest.fn().mockResolvedValue(undefined);
  const logger = overrides.logger || { error: jest.fn(), warn: jest.fn(), log: jest.fn() };
  const app = createApp({ channelSecret: CHANNEL_SECRET, handleEvent, audioStore, logger });
  return { app, audioStore, handleEvent, logger };
}

function audioEvent(overrides = {}) {
  return {
    type: 'message',
    mode: 'active',
    replyToken: 'reply-token',
    source: { type: 'user', userId: 'U-student' },
    message: { type: 'audio', id: '123456', duration: 4000, contentProvider: { type: 'line' } },
    ...overrides,
  };
}

module.exports = { CHANNEL_SECRET, sign, buildTestApp, audioEvent };
