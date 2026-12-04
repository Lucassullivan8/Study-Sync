"use strict";

const {
  applyCors,
  consumeRateLimit,
  createAccessToken,
  isConfigured,
  requestIp,
  safeEqual,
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
  if (!isConfigured()) {
    return sendJson(res, 503, { error: "Demo access is not configured on the server." });
  }

  try {
    if (!await consumeRateLimit(`auth:${requestIp(req)}`, 10, 900)) {
      return sendJson(res, 429, { error: "Too many sign-in attempts. Try again later." });
    }
  } catch (error) {
    console.error("Authentication rate-limit failure:", error.message);
    return sendJson(res, 503, { error: "Sign-in is temporarily unavailable." });
  }

  const password = req.body && typeof req.body.password === "string" ? req.body.password : "";
  if (!safeEqual(password, process.env.DEMO_PASSWORD)) {
    return sendJson(res, 401, { error: "Incorrect demo password." });
  }
  return sendJson(res, 200, { token: createAccessToken(), expiresIn: 28800 });
};
