'use strict';

const TTS_URL = 'https://translate.google.com/translate_tts';
// The endpoint rejects longer inputs, so text is spoken in chunks.
const MAX_CHUNK_CHARS = 100;
const MAX_TEXT_CHARS = 1500;
const REQUEST_TIMEOUT_MS = 15_000;
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

/** Splits text into chunks of at most `maxChars`, breaking between words. */
function splitText(text, maxChars = MAX_CHUNK_CHARS) {
  const words = text
    .split(/\s+/)
    .filter(Boolean)
    // A single "word" longer than a chunk is cut into pieces.
    .flatMap((word) => word.match(new RegExp(`.{1,${maxChars}}`, 'gu')));

  const chunks = [];
  let current = '';
  for (const word of words) {
    if (current && current.length + 1 + word.length > maxChars) {
      chunks.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
}

function createTextToSpeech({ lang = 'en', fetchImpl = fetch } = {}) {
  /** Resolves to a Buffer of MP3 audio speaking `text`. */
  async function synthesize(text) {
    const chunks = splitText(String(text).slice(0, MAX_TEXT_CHARS));
    if (chunks.length === 0) {
      throw new Error('No text to speak');
    }

    const parts = [];
    for (const [index, chunk] of chunks.entries()) {
      const url = new URL(TTS_URL);
      url.search = new URLSearchParams({
        ie: 'UTF-8',
        tl: lang,
        q: chunk,
        total: String(chunks.length),
        idx: String(index),
        client: 'tw-ob',
        textlen: String(chunk.length),
      }).toString();

      const response = await fetchImpl(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || !contentType.startsWith('audio/')) {
        throw new Error(`Text-to-speech request failed with status ${response.status}`);
      }
      parts.push(Buffer.from(await response.arrayBuffer()));
    }
    return Buffer.concat(parts);
  }

  return { synthesize };
}

module.exports = { createTextToSpeech, splitText, MAX_CHUNK_CHARS, MAX_TEXT_CHARS };
