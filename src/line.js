'use strict';

// LINE rejects text messages longer than this.
const MAX_TEXT_LENGTH = 5000;

function clampText(text) {
  return text.length > MAX_TEXT_LENGTH ? `${text.slice(0, MAX_TEXT_LENGTH - 1)}…` : text;
}

/**
 * The handful of LINE Messaging API calls this bot needs, wrapped so the rest
 * of the code (and the tests) do not depend on the SDK's request shapes.
 */
function createLineGateway(client) {
  return {
    replyText(replyToken, text) {
      return client.replyMessage({
        replyToken,
        messages: [{ type: 'text', text: clampText(text) }],
      });
    },

    pushText(to, text) {
      return client.pushMessage({
        to,
        messages: [{ type: 'text', text: clampText(text) }],
      });
    },

    pushAudio(to, originalContentUrl, durationMs) {
      return client.pushMessage({
        to,
        messages: [{ type: 'audio', originalContentUrl, duration: durationMs }],
      });
    },

    /** Resolves to a readable stream of the message's binary content. */
    getContent(messageId) {
      return client.getMessageContent(messageId);
    },
  };
}

module.exports = { createLineGateway, MAX_TEXT_LENGTH };
