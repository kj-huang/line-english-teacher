'use strict';

const { createTextToSpeech, splitText, MAX_CHUNK_CHARS, MAX_TEXT_CHARS } = require('../src/tts');

function audioResponse(bytes) {
  return new Response(Buffer.from(bytes), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
}

describe('splitText', () => {
  it('keeps short text in one chunk', () => {
    expect(splitText('I have an apple.')).toEqual(['I have an apple.']);
  });

  it('splits long text between words without losing any', () => {
    const text = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
    const chunks = splitText(text);

    expect(chunks.length).toBeGreaterThan(1);
    chunks.forEach((chunk) => expect(chunk.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS));
    expect(chunks.join(' ')).toBe(text);
  });

  it('cuts words longer than a chunk', () => {
    const chunks = splitText('a'.repeat(250));
    expect(chunks.map((chunk) => chunk.length)).toEqual([100, 100, 50]);
  });

  it('returns nothing for blank text', () => {
    expect(splitText('  \n ')).toEqual([]);
  });
});

describe('synthesize', () => {
  it('requests every chunk over HTTPS and joins the audio', async () => {
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(audioResponse('AA'))
      .mockResolvedValueOnce(audioResponse('BB'));
    const text = `${'x'.repeat(90)} ${'y'.repeat(90)}`;

    const audio = await createTextToSpeech({ fetchImpl }).synthesize(text);

    expect(audio.toString()).toBe('AABB');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const urls = fetchImpl.mock.calls.map(([url]) => url);
    urls.forEach((url) => {
      expect(url.protocol).toBe('https:');
      expect(url.hostname).toBe('translate.google.com');
      expect(url.searchParams.get('tl')).toBe('en');
      expect(url.searchParams.get('total')).toBe('2');
    });
    expect(urls[0].searchParams.get('q')).toBe('x'.repeat(90));
    expect(urls[1].searchParams.get('idx')).toBe('1');
  });

  it('encodes text that contains URL syntax', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(audioResponse('A'));
    await createTextToSpeech({ fetchImpl }).synthesize('Tom & Jerry? #1 100%');

    const [url] = fetchImpl.mock.calls[0];
    expect(url.searchParams.get('q')).toBe('Tom & Jerry? #1 100%');
    expect(url.searchParams.get('client')).toBe('tw-ob');
  });

  it('caps the amount of text it speaks', async () => {
    const fetchImpl = jest.fn(async () => audioResponse('A'));
    await createTextToSpeech({ fetchImpl }).synthesize('word '.repeat(5000));

    const spoken = fetchImpl.mock.calls.reduce((sum, [url]) => sum + url.searchParams.get('q').length, 0);
    expect(spoken).toBeLessThanOrEqual(MAX_TEXT_CHARS);
  });

  it('fails on an error status', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response('nope', { status: 429 }));
    await expect(createTextToSpeech({ fetchImpl }).synthesize('hello')).rejects.toThrow('429');
  });

  it('fails when the answer is not audio', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response('<html>captcha</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
    );
    await expect(createTextToSpeech({ fetchImpl }).synthesize('hello')).rejects.toThrow();
  });

  it('fails on empty text', async () => {
    await expect(createTextToSpeech({ fetchImpl: jest.fn() }).synthesize('   ')).rejects.toThrow('No text');
  });
});
