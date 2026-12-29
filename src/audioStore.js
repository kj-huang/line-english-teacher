'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FILE_NAME_PATTERN = /^[a-f0-9]{64}\.mp3$/;

/**
 * Short-lived storage for the audio replies LINE downloads from us.
 *
 * Every clip gets an unguessable name and is deleted after `ttlMs`, so one
 * user's reply cannot be fetched (or overwritten) by anyone else.
 */
class AudioStore {
  constructor({ ttlMs, maxFiles = 200, baseDir = os.tmpdir() }) {
    this.ttlMs = ttlMs;
    this.maxFiles = maxFiles;
    this.dir = fs.mkdtempSync(path.join(baseDir, 'line-teacher-audio-'));
    this.timers = new Map();
  }

  /** Stores `buffer` and resolves to the file name it is served under. */
  async save(buffer) {
    while (this.timers.size >= this.maxFiles) {
      // Map keeps insertion order, so the first key is the oldest clip.
      await this.remove(this.timers.keys().next().value);
    }

    const name = `${crypto.randomBytes(32).toString('hex')}.mp3`;
    await fs.promises.writeFile(path.join(this.dir, name), buffer, { mode: 0o600 });

    const timer = setTimeout(() => {
      this.remove(name).catch(() => {});
    }, this.ttlMs);
    timer.unref();
    this.timers.set(name, timer);
    return name;
  }

  /** True only for a well-formed name of a clip that has not expired. */
  has(name) {
    return typeof name === 'string' && FILE_NAME_PATTERN.test(name) && this.timers.has(name);
  }

  pathFor(name) {
    if (!this.has(name)) {
      throw new Error('Unknown audio file');
    }
    return path.join(this.dir, name);
  }

  async remove(name) {
    const timer = this.timers.get(name);
    if (timer === undefined) {
      return;
    }
    clearTimeout(timer);
    this.timers.delete(name);
    await fs.promises.rm(path.join(this.dir, name), { force: true });
  }

  /** Cancels pending clean-ups and deletes everything on disk. */
  async close() {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    await fs.promises.rm(this.dir, { recursive: true, force: true });
  }
}

module.exports = { AudioStore };
