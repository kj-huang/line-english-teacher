'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const MESSAGES = {
  rateLimited: "You've reached today's limit. Please try again tomorrow.",
  tooLong: (seconds) => `That recording is too long. Please keep it under ${seconds} seconds.`,
  noSpeech: "Sorry, I couldn't hear any speech in that recording.",
  failed: 'Sorry, something went wrong while processing your recording. Please try again later.',
};

/** Passes data through, failing the stream once more than `maxBytes` went by. */
function byteLimit(maxBytes) {
  let seen = 0;
  return new Transform({
    transform(chunk, _encoding, callback) {
      seen += chunk.length;
      if (seen > maxBytes) {
        callback(new Error(`Audio content exceeds ${maxBytes} bytes`));
      } else {
        callback(null, chunk);
      }
    },
  });
}

/**
 * Builds the function that handles a single (already authenticated) LINE
 * webhook event: a voice message is transcribed, corrected and answered with
 * the corrected text plus a spoken version of it.
 */
function createEventHandler({
  line,
  tutor,
  tts,
  media,
  audioStore,
  rateLimiter,
  publicBaseUrl,
  ownerUserId = null,
  maxAudioSeconds,
  maxAudioBytes,
  logger = console,
}) {
  async function isAllowed(userId) {
    if (ownerUserId && userId === ownerUserId) {
      return true;
    }
    try {
      await rateLimiter.consume(userId);
      return true;
    } catch (err) {
      // The limiter rejects with a result object when the quota is used up
      // and with an Error when it is broken; deny in both cases.
      if (err instanceof Error) {
        logger.error('Rate limiter failed:', err);
      }
      return false;
    }
  }

  async function sendSpokenReply(userId, text) {
    const audio = await tts.synthesize(text);
    const name = await audioStore.save(audio);
    const durationMs = await media.getDurationMs(audioStore.pathFor(name));
    await line.pushAudio(userId, `${publicBaseUrl}/public/${name}`, durationMs);
  }

  async function processRecording(userId, messageId) {
    const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'line-teacher-'));
    try {
      const inputPath = path.join(workDir, 'input');
      const mp3Path = path.join(workDir, 'speech.mp3');

      await pipeline(
        await line.getContent(messageId),
        byteLimit(maxAudioBytes),
        fs.createWriteStream(inputPath, { mode: 0o600 }),
      );
      await media.convertToMp3(inputPath, mp3Path, { maxSeconds: maxAudioSeconds });

      const original = await tutor.transcribe(mp3Path);
      if (!original) {
        await line.pushText(userId, MESSAGES.noSpeech);
        return;
      }

      const improvement = await tutor.correct(original);
      await line.pushText(userId, `Origin: ${original}\n\nImprovement: ${improvement}`);

      try {
        await sendSpokenReply(userId, improvement);
      } catch (err) {
        // The user already has the written correction; audio is a bonus.
        logger.error('Could not send the spoken reply:', err);
      }
    } finally {
      await fs.promises.rm(workDir, { recursive: true, force: true });
    }
  }

  return async function handleEvent(event) {
    if (!event || event.type !== 'message' || event.mode === 'standby') {
      return;
    }

    const { message, replyToken } = event;
    const userId = event.source?.userId;
    if (!message || message.type !== 'audio' || typeof userId !== 'string' || !userId) {
      return;
    }
    // Only recordings stored by LINE can be downloaded through its API.
    if (message.contentProvider && message.contentProvider.type !== 'line') {
      return;
    }
    if (typeof message.id !== 'string' || !/^\d+$/.test(message.id)) {
      return;
    }

    if (Number(message.duration) > maxAudioSeconds * 1000) {
      await line.replyText(replyToken, MESSAGES.tooLong(maxAudioSeconds));
      return;
    }

    if (!(await isAllowed(userId))) {
      await line.replyText(replyToken, MESSAGES.rateLimited);
      return;
    }

    try {
      await processRecording(userId, message.id);
    } catch (err) {
      logger.error(`Failed to process message ${message.id}:`, err);
      // Tell the user without leaking any internal detail.
      await line.replyText(replyToken, MESSAGES.failed).catch((replyErr) => {
        logger.error('Could not send the failure notice:', replyErr);
      });
    }
  };
}

module.exports = { createEventHandler, MESSAGES };
