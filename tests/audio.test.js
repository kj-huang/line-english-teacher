'use strict';

const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

const { AudioStore } = require('../src/audioStore');
const { buildTestApp } = require('./helpers');

describe('AudioStore', () => {
  let store;

  afterEach(() => store.close());

  it('stores clips under unguessable names', async () => {
    store = new AudioStore({ ttlMs: 60_000 });
    const first = await store.save(Buffer.from('a'));
    const second = await store.save(Buffer.from('b'));

    expect(first).toMatch(/^[a-f0-9]{64}\.mp3$/);
    expect(first).not.toBe(second);
    expect(fs.readFileSync(store.pathFor(first), 'utf8')).toBe('a');
  });

  it('expires clips', async () => {
    store = new AudioStore({ ttlMs: 20 });
    const name = await store.save(Buffer.from('a'));
    const filePath = store.pathFor(name);

    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(store.has(name)).toBe(false);
    expect(fs.existsSync(filePath)).toBe(false);
  });

  it('evicts the oldest clip when full', async () => {
    store = new AudioStore({ ttlMs: 60_000, maxFiles: 2 });
    const first = await store.save(Buffer.from('1'));
    const second = await store.save(Buffer.from('2'));
    const third = await store.save(Buffer.from('3'));

    expect(store.has(first)).toBe(false);
    expect(store.has(second)).toBe(true);
    expect(store.has(third)).toBe(true);
  });

  it('only knows names it created', async () => {
    store = new AudioStore({ ttlMs: 60_000 });
    fs.writeFileSync(path.join(store.dir, 'planted.mp3'), 'x');

    expect(store.has('planted.mp3')).toBe(false);
    expect(store.has('../etc/passwd')).toBe(false);
    expect(store.has(undefined)).toBe(false);
    expect(() => store.pathFor('planted.mp3')).toThrow();
  });

  it('removes its directory on close', async () => {
    store = new AudioStore({ ttlMs: 60_000 });
    await store.save(Buffer.from('a'));
    await store.close();

    expect(fs.existsSync(store.dir)).toBe(false);
  });
});

describe('GET /public/:file', () => {
  let app;
  let audioStore;

  beforeEach(() => {
    ({ app, audioStore } = buildTestApp());
  });

  afterEach(() => audioStore.close());

  it('serves a stored clip as MP3', async () => {
    const name = await audioStore.save(Buffer.from('mp3-bytes'));
    const response = await request(app).get(`/public/${name}`).buffer(true).parse((res, done) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('audio/mpeg');
    expect(response.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(response.body.toString()).toBe('mp3-bytes');
  });

  it('supports range requests', async () => {
    const name = await audioStore.save(Buffer.from('0123456789'));
    const response = await request(app).get(`/public/${name}`).set('Range', 'bytes=2-5');

    expect(response.status).toBe(206);
    expect(response.headers['content-range']).toBe('bytes 2-5/10');
  });

  it('returns 404 for unknown, expired or malformed names', async () => {
    const name = await audioStore.save(Buffer.from('x'));
    await audioStore.remove(name);
    fs.writeFileSync(path.join(audioStore.dir, 'planted.mp3'), 'x');

    const paths = [
      `/public/${name}`,
      `/public/${'a'.repeat(64)}.mp3`,
      '/public/planted.mp3',
      '/public/return.wav',
      '/public/..%2F..%2Fpackage.json',
      '/public/%2e%2e%2f%2e%2e%2fapp.js',
      '/public/',
    ];
    for (const target of paths) {
      const response = await request(app).get(target);
      expect(response.status).toBe(404);
    }
  });
});
