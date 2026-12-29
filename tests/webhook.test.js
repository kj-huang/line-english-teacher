'use strict';

const request = require('supertest');

const { audioEvent, buildTestApp, sign } = require('./helpers');

function post(app, body, signature) {
  const req = request(app).post('/webhook').set('Content-Type', 'application/json');
  if (signature !== undefined) {
    req.set('X-Line-Signature', signature);
  }
  return req.send(body);
}

describe('POST /webhook', () => {
  let app;
  let audioStore;
  let handleEvent;
  let logger;

  beforeEach(() => {
    ({ app, audioStore, handleEvent, logger } = buildTestApp());
  });

  afterEach(() => audioStore.close());

  it('rejects requests without a signature', async () => {
    const body = JSON.stringify({ events: [audioEvent()] });
    const response = await post(app, body);
    expect(response.status).toBe(401);
    expect(handleEvent).not.toHaveBeenCalled();
  });

  it('rejects requests signed with the wrong secret', async () => {
    const body = JSON.stringify({ events: [audioEvent()] });
    const response = await post(app, body, sign(body, 'not-the-secret'));
    expect(response.status).toBe(401);
    expect(handleEvent).not.toHaveBeenCalled();
  });

  it('rejects a body that was changed after signing', async () => {
    const signed = JSON.stringify({ events: [audioEvent()] });
    const tampered = signed.replace('U-student', 'U-someone-else');
    const response = await post(app, tampered, sign(signed));
    expect(response.status).toBe(401);
    expect(handleEvent).not.toHaveBeenCalled();
  });

  it('rejects a malformed signature header', async () => {
    const body = JSON.stringify({ events: [] });
    const response = await post(app, body, '***not base64***');
    expect(response.status).toBe(401);
  });

  it('accepts the verification call that has no events', async () => {
    const body = JSON.stringify({ destination: 'U-bot', events: [] });
    const response = await post(app, body, sign(body));
    expect(response.status).toBe(200);
    expect(handleEvent).not.toHaveBeenCalled();
  });

  it('hands every event of a signed request to the handler', async () => {
    const events = [audioEvent(), audioEvent({ replyToken: 'second' })];
    const body = JSON.stringify({ events });
    const response = await post(app, body, sign(body));

    expect(response.status).toBe(200);
    await new Promise((resolve) => setImmediate(resolve));
    expect(handleEvent.mock.calls.map(([event]) => event)).toEqual(events);
  });

  it('does not crash on a signed payload without an events array', async () => {
    for (const payload of ['{}', '{"events":"nope"}', 'null', '[]']) {
      const response = await post(app, payload, sign(payload));
      expect(response.status).toBe(200);
    }
    expect(handleEvent).not.toHaveBeenCalled();
  });

  it('answers 400 to signed bodies that are not JSON', async () => {
    const body = 'not json';
    const response = await post(app, body, sign(body));
    expect(response.status).toBe(400);
  });

  it('keeps serving when the handler throws', async () => {
    handleEvent.mockRejectedValueOnce(new Error('boom'));
    const body = JSON.stringify({ events: [audioEvent(), audioEvent()] });
    const response = await post(app, body, sign(body));

    expect(response.status).toBe(200);
    await new Promise((resolve) => setImmediate(resolve));
    expect(handleEvent).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalled();
  });

  it('refuses oversized bodies', async () => {
    const body = JSON.stringify({ events: [], padding: 'x'.repeat(2 * 1024 * 1024) });
    const response = await post(app, body, sign(body));
    expect(response.status).toBe(413);
    expect(response.body).toEqual({ error: 'Payload Too Large' });
  });
});
