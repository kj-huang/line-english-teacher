'use strict';

const { validateSignature } = require('@line/bot-sdk');

/**
 * Express middleware that authenticates a LINE webhook call.
 *
 * Expects `req.body` to be the raw request bytes (use `express.raw()` before
 * it): the signature is an HMAC over the exact bytes LINE sent, so the body
 * must not be parsed first. On success `req.body` is replaced by the parsed
 * JSON payload.
 */
function verifyLineSignature(channelSecret) {
  if (!channelSecret) {
    throw new Error('A LINE channel secret is required to verify webhooks');
  }

  return function lineSignatureMiddleware(req, res, next) {
    const signature = req.get('x-line-signature');
    const rawBody = req.body;

    if (
      !signature ||
      !Buffer.isBuffer(rawBody) ||
      !validateSignature(rawBody, channelSecret, signature)
    ) {
      return res.status(401).json({ error: 'Invalid signature' });
    }

    try {
      req.body = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Invalid JSON' });
    }

    return next();
  };
}

module.exports = { verifyLineSignature };
