'use strict';

const fs = require('node:fs');
const { Readable } = require('node:stream');
const { RateLimiterMemory } = require('rate-limiter-flexible');

const { AudioStore } = require('../src/audioStore');
const { createEventHandler, MESSAGES } = require('../src/eventHandler');
const { audioEvent } = require('./helpers');

describe('event handler', () => {
  let audioStore;
  let deps;
  let handleEvent;

  function build(overrides = {}) {
    deps = {
      line: {
        replyText: jest.fn().mockResolvedValue(undefined),
        pushText: jest.fn().mockResolvedValue(undefined),
        pushAudio: jest.fn().mockResolvedValue(undefined),
        getContent: jest.fn(async () => Readable.from([Buffer.from('fake-m4a-bytes')])),
      },
      tutor: {
        transcribe: jest.fn().mockResolvedValue('I has a apple'),
        correct: jest.fn().mockResolvedValue('I have an apple.'),
      },
      tts: { synthesize: jest.fn().mockResolvedValue(Buffer.from('fake-mp3-bytes')) },
      media: {
        convertToMp3: jest.fn(async (_input, output) => fs.promises.writeFile(output, 'mp3')),
        getDurationMs: jest.fn().mockResolvedValue(2345),
      },
      audioStore,
      rateLimiter: new RateLimiterMemory({ points: 1, duration: 86_400 }),
      publicBaseUrl: 'https://bot.example.com',
      ownerUserId: 'U-owner',
      maxAudioSeconds: 60,
      maxAudioBytes: 1024,
      logger: { error: jest.fn() },
      ...overrides,
    };
    handleEvent = createEventHandler(deps);
  }

  beforeEach(() => {
    audioStore = new AudioStore({ ttlMs: 60_000 });
    build();
  });

  afterEach(() => audioStore.close());

  it('replies with the correction as text and as audio', async () => {
    await handleEvent(audioEvent());

    expect(deps.line.getContent).toHaveBeenCalledWith('123456');
    expect(deps.line.pushText).toHaveBeenCalledWith(
      'U-student',
      'Origin: I has a apple\n\nImprovement: I have an apple.',
    );
    expect(deps.tts.synthesize).toHaveBeenCalledWith('I have an apple.');

    const [to, url, duration] = deps.line.pushAudio.mock.calls[0];
    expect(to).toBe('U-student');
    expect(url).toMatch(/^https:\/\/bot\.example\.com\/public\/[a-f0-9]{64}\.mp3$/);
    expect(duration).toBe(2345);
    expect(audioStore.has(url.split('/').pop())).toBe(true);
  });

  it('gives each reply its own audio URL', async () => {
    build({ rateLimiter: new RateLimiterMemory({ points: 5, duration: 86_400 }) });
    await handleEvent(audioEvent());
    await handleEvent(audioEvent({ source: { type: 'user', userId: 'U-other' } }));

    const urls = deps.line.pushAudio.mock.calls.map(([, url]) => url);
    expect(new Set(urls).size).toBe(2);
  });

  it('removes its temporary files afterwards', async () => {
    let workDir;
    deps.media.convertToMp3.mockImplementation(async (input, output) => {
      workDir = require('node:path').dirname(input);
      await fs.promises.writeFile(output, 'mp3');
    });

    await handleEvent(audioEvent());

    expect(fs.existsSync(workDir)).toBe(false);
  });

  it('limits a user to the daily quota', async () => {
    await handleEvent(audioEvent());
    await handleEvent(audioEvent({ replyToken: 'second-token' }));

    expect(deps.tutor.transcribe).toHaveBeenCalledTimes(1);
    expect(deps.line.replyText).toHaveBeenCalledWith('second-token', MESSAGES.rateLimited);
  });

  it('does not limit the owner', async () => {
    const event = audioEvent({ source: { type: 'user', userId: 'U-owner' } });
    await handleEvent(event);
    await handleEvent(event);

    expect(deps.tutor.transcribe).toHaveBeenCalledTimes(2);
    expect(deps.line.replyText).not.toHaveBeenCalled();
  });

  it('does not treat a missing user id as the owner when no owner is configured', async () => {
    build({ ownerUserId: null });
    await handleEvent(audioEvent({ source: { type: 'group', groupId: 'G1' } }));

    expect(deps.line.getContent).not.toHaveBeenCalled();
  });

  it('denies access when the rate limiter itself fails', async () => {
    build({ rateLimiter: { consume: jest.fn().mockRejectedValue(new Error('store down')) } });
    await handleEvent(audioEvent());

    expect(deps.line.getContent).not.toHaveBeenCalled();
    expect(deps.line.replyText).toHaveBeenCalledWith('reply-token', MESSAGES.rateLimited);
  });

  it.each([
    ['a text message', audioEvent({ message: { type: 'text', id: '1', text: 'hi' } })],
    ['a follow event', { type: 'follow', source: { type: 'user', userId: 'U-student' } }],
    ['a standby event', audioEvent({ mode: 'standby' })],
    ['externally hosted audio', audioEvent({
      message: { type: 'audio', id: '1', duration: 1000, contentProvider: { type: 'external' } },
    })],
    ['a non-numeric message id', audioEvent({
      message: { type: 'audio', id: '../../v2/bot/info', duration: 1000 },
    })],
    ['nothing at all', null],
  ])('ignores %s without using up the quota', async (_name, event) => {
    await handleEvent(event);

    expect(deps.line.getContent).not.toHaveBeenCalled();
    expect(deps.line.replyText).not.toHaveBeenCalled();

    await handleEvent(audioEvent());
    expect(deps.tutor.transcribe).toHaveBeenCalledTimes(1);
  });

  it('refuses recordings that are too long before downloading them', async () => {
    await handleEvent(audioEvent({
      message: { type: 'audio', id: '9', duration: 61_000, contentProvider: { type: 'line' } },
    }));

    expect(deps.line.getContent).not.toHaveBeenCalled();
    expect(deps.line.replyText).toHaveBeenCalledWith('reply-token', MESSAGES.tooLong(60));
  });

  it('stops downloading content that exceeds the size limit', async () => {
    deps.line.getContent.mockResolvedValue(Readable.from([Buffer.alloc(800), Buffer.alloc(800)]));
    await handleEvent(audioEvent());

    expect(deps.media.convertToMp3).not.toHaveBeenCalled();
    expect(deps.line.replyText).toHaveBeenCalledWith('reply-token', MESSAGES.failed);
  });

  it('tells the user when nothing was said', async () => {
    deps.tutor.transcribe.mockResolvedValue('');
    await handleEvent(audioEvent());

    expect(deps.tutor.correct).not.toHaveBeenCalled();
    expect(deps.line.pushText).toHaveBeenCalledWith('U-student', MESSAGES.noSpeech);
  });

  it('reports failures to the user without internal details', async () => {
    deps.tutor.correct.mockRejectedValue(new Error('401 Incorrect API key provided: sk-secret'));
    await handleEvent(audioEvent());

    expect(deps.line.pushText).not.toHaveBeenCalled();
    expect(deps.line.pushAudio).not.toHaveBeenCalled();
    expect(deps.line.replyText).toHaveBeenCalledWith('reply-token', MESSAGES.failed);
    expect(deps.logger.error).toHaveBeenCalled();
  });

  it('still delivers the text when the spoken reply fails', async () => {
    deps.tts.synthesize.mockRejectedValue(new Error('tts down'));
    await handleEvent(audioEvent());

    expect(deps.line.pushText).toHaveBeenCalledTimes(1);
    expect(deps.line.pushAudio).not.toHaveBeenCalled();
    expect(deps.line.replyText).not.toHaveBeenCalled();
  });

  it('survives a failing failure notice', async () => {
    deps.tutor.transcribe.mockRejectedValue(new Error('boom'));
    deps.line.replyText.mockRejectedValue(new Error('reply token expired'));

    await expect(handleEvent(audioEvent())).resolves.toBeUndefined();
  });
});
