'use strict';

const request = require('supertest');

const { createRuntime } = require('../src/bootstrap');
const { loadConfig } = require('../src/config');
const { sign } = require('./helpers');

describe('createRuntime', () => {
  const config = loadConfig({
    LINE_CHANNEL_ACCESS_TOKEN: 'token',
    LINE_CHANNEL_SECRET: 'runtime-secret',
    OPENAI_API_KEY: 'sk-test',
    WEB_HOST: 'https://bot.example.com',
  });
  let runtime;

  beforeAll(() => {
    runtime = createRuntime(config, { logger: { error: jest.fn() } });
  });

  afterAll(() => runtime.close());

  it('builds a working app from real clients', async () => {
    const response = await request(runtime.app).get('/health');
    expect(response.status).toBe(200);
  });

  it('verifies webhooks with the configured channel secret', async () => {
    const body = JSON.stringify({ events: [] });

    const good = await request(runtime.app).post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Line-Signature', sign(body, 'runtime-secret'))
      .send(body);
    const bad = await request(runtime.app).post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Line-Signature', sign(body, 'other-secret'))
      .send(body);

    expect(good.status).toBe(200);
    expect(bad.status).toBe(401);
  });
});
