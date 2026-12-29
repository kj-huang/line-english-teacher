'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const FFMPEG_TIMEOUT_MS = 60_000;
const FFPROBE_TIMEOUT_MS = 15_000;

/**
 * Converts an audio file to MP3 with ffmpeg.
 *
 * The input is content uploaded by a LINE user, so ffmpeg is only allowed to
 * read local files (no playlists pointing at URLs), the output length is
 * capped, and a hung process is killed after a timeout.
 */
async function convertToMp3(inputPath, outputPath, { maxSeconds }) {
  await execFileAsync(
    'ffmpeg',
    [
      '-nostdin',
      '-hide_banner',
      '-loglevel', 'error',
      '-protocol_whitelist', 'file',
      '-y',
      '-i', inputPath,
      '-vn',
      '-t', String(maxSeconds),
      '-f', 'mp3',
      outputPath,
    ],
    { timeout: FFMPEG_TIMEOUT_MS, killSignal: 'SIGKILL' },
  );
}

/** Returns the duration of an audio file in whole milliseconds. */
async function getDurationMs(filePath) {
  const { stdout } = await execFileAsync(
    'ffprobe',
    [
      '-v', 'error',
      '-protocol_whitelist', 'file',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath,
    ],
    { timeout: FFPROBE_TIMEOUT_MS, killSignal: 'SIGKILL' },
  );

  const seconds = Number.parseFloat(stdout);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error('Could not determine audio duration');
  }
  return Math.round(seconds * 1000);
}

module.exports = { convertToMp3, getDurationMs };
