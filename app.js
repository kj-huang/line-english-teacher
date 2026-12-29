'use strict';

const http = require('node:http');
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');

const { verifyLineSignature } = require('./src/lineSignature');

// LINE webhook payloads are a few kilobytes of JSON.
const WEBHOOK_BODY_LIMIT = '1mb';

/**
 * Builds the Express application.
 *
 * @param {object} deps
 * @param {string} deps.channelSecret  LINE channel secret used to verify webhooks.
 * @param {(event: object) => Promise<void>} deps.handleEvent  Handles one webhook event.
 * @param {import('./src/audioStore').AudioStore} deps.audioStore  Audio replies to serve.
 * @param {string|false} [deps.requestLogFormat]  morgan format, or false to disable.
 */
function createApp({ channelSecret, handleEvent, audioStore, requestLogFormat = false, logger = console }) {
  const app = express();

  app.disable('x-powered-by');
  // The audio replies are fetched by LINE's servers and apps, i.e. cross-origin.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  if (requestLogFormat) {
    app.use(morgan(requestLogFormat));
  }

  app.get('/', (req, res) => {
    res.send('Live');
  });

  app.get('/health', (req, res) => {
    res.send('OK');
  });

  // Audio replies, addressed by an unguessable name that expires.
  app.get('/public/:file', (req, res, next) => {
    const { file } = req.params;
    if (!audioStore.has(file)) {
      return next();
    }
    return res.sendFile(
      file,
      {
        root: audioStore.dir,
        dotfiles: 'deny',
        headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=0' },
      },
      (err) => {
        if (err && !res.headersSent) {
          next();
        }
      },
    );
  });

  app.post(
    '/webhook',
    express.raw({ type: () => true, limit: WEBHOOK_BODY_LIMIT }),
    verifyLineSignature(channelSecret),
    (req, res) => {
      const events = Array.isArray(req.body?.events) ? req.body.events : [];

      // Acknowledge straight away, as LINE asks, then do the slow work.
      res.sendStatus(200);

      (async () => {
        for (const event of events) {
          try {
            await handleEvent(event);
          } catch (err) {
            logger.error('Unhandled error while processing a webhook event:', err);
          }
        }
      })();
    },
  );

  app.use((req, res) => {
    res.status(404).json({ error: 'Not Found' });
  });

  // eslint-disable-next-line no-unused-vars -- Express needs all four arguments.
  app.use((err, req, res, next) => {
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status >= 500) {
      logger.error(err);
    }
    if (res.headersSent) {
      res.destroy();
      return;
    }
    // Never expose error details to the client.
    res.status(status).json({ error: http.STATUS_CODES[status] || 'Error' });
  });

  return app;
}

module.exports = { createApp };
