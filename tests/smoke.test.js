'use strict';

const request = require('supertest');

const { buildTestApp } = require('./helpers');

describe('basic routes', () => {
  let app;
  let audioStore;

  beforeAll(() => {
    ({ app, audioStore } = buildTestApp());
  });

  afterAll(() => audioStore.close());

  it('returns 200 on /', async () => {
    const response = await request(app).get('/');
    expect(response.status).toBe(200);
    expect(response.text).toEqual('Live');
  });

  it('returns 200 on /health', async () => {
    const response = await request(app).get('/health');
    expect(response.status).toBe(200);
    expect(response.text).toEqual('OK');
  });

  it('answers unknown routes with a JSON 404', async () => {
    const response = await request(app).get('/nope');
    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'Not Found' });
  });

  it('sends security headers and hides the framework', async () => {
    const response = await request(app).get('/health');
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });
});
