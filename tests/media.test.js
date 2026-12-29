'use strict';

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { convertToMp3, getDurationMs } = require('../src/media');

const hasFfmpeg =
  spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;
const describeWithFfmpeg = hasFfmpeg ? describe : describe.skip;

describeWithFfmpeg('media (needs ffmpeg on the PATH)', () => {
  let dir;
  let recording;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-test-'));
    // No extension, like the file the event handler downloads from LINE.
    recording = path.join(dir, 'input');
    execFileSync('ffmpeg', [
      '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
      '-c:a', 'aac', '-f', 'mp4', recording,
    ]);
  });

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('converts an m4a recording to MP3', async () => {
    const output = path.join(dir, 'speech.mp3');
    await convertToMp3(recording, output, { maxSeconds: 60 });

    const duration = await getDurationMs(output);
    expect(Number.isInteger(duration)).toBe(true);
    expect(duration).toBeGreaterThan(2800);
    expect(duration).toBeLessThan(3300);
  });

  it('cuts recordings at the maximum length', async () => {
    const output = path.join(dir, 'short.mp3');
    await convertToMp3(recording, output, { maxSeconds: 1 });

    expect(await getDurationMs(output)).toBeLessThan(1300);
  });

  it('rejects input that is not audio', async () => {
    const bogus = path.join(dir, 'bogus');
    fs.writeFileSync(bogus, 'this is not audio');

    await expect(convertToMp3(bogus, path.join(dir, 'bogus.mp3'), { maxSeconds: 60 })).rejects.toThrow();
    await expect(getDurationMs(bogus)).rejects.toThrow();
  });

  it('does not fetch network locations named by a playlist', async () => {
    let hits = 0;
    const server = http.createServer((req, res) => {
      hits += 1;
      res.end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const playlist = path.join(dir, 'playlist.m3u8');
      fs.writeFileSync(playlist, [
        '#EXTM3U',
        '#EXT-X-TARGETDURATION:1',
        '#EXTINF:1,',
        `http://127.0.0.1:${server.address().port}/segment.ts`,
        '#EXT-X-ENDLIST',
        '',
      ].join('\n'));

      await expect(convertToMp3(playlist, path.join(dir, 'p.mp3'), { maxSeconds: 60 })).rejects.toThrow();
      expect(hits).toBe(0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
