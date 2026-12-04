"use strict";

const {
  applyCors,
  consumeRateLimit,
  hasDemoPassword,
  hasValidDemoPassword,
  requestIp,
  sendJson
} = require("../server/security");

module.exports = async function handler(req, res) {
  const originAllowed = applyCors(req, res);
  if (req.method === "OPTIONS") {
    res.statusCode = originAllowed ? 204 : 403;
    return res.end();
  }
  if (!originAllowed) return sendJson(res, 403, { error: "Origin is not allowed." });
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed." });
  if (!hasDemoPassword()) {
    return sendJson(res, 503, { error: "Demo access is not configured on the server." });
  }

  if (!consumeRateLimit(`auth:${requestIp(req)}`, 10, 900)) {
    return sendJson(res, 429, { error: "Too many sign-in attempts. Try again later." });
  }

  if (!hasValidDemoPassword(req)) {
    return sendJson(res, 401, { error: "Incorrect demo password." });
  }
  return sendJson(res, 200, { authorized: true });
};
