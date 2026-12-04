"use strict";

const crypto = require("node:crypto");

const rateLimits = new Map();
const DEFAULT_ORIGINS = [
  "https://lucassullivan8.github.io",
  "https://studysyncbsad281.vercel.app"
];

function allowedOrigins() {
  const configured = process.env.ALLOWED_ORIGINS;
  return configured
    ? configured.split(",").map(origin => origin.trim()).filter(Boolean)
    : DEFAULT_ORIGINS;
}

function applyCors(req, res) {
  const origin = req.headers.origin;
  res.setHeader("Vary", "Origin");
  if (!origin || !allowedOrigins().includes(origin)) {
    return false;
  }
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Max-Age", "600");
  return true;
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function hasDemoPassword() {
  return Boolean(process.env.DEMO_PASSWORD);
}

function hasGeminiApiKey() {
  return Boolean(process.env.GEMINI_API_KEY);
}

function requestIp(req) {
  const address = req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-real-ip"] ||
    req.headers["x-forwarded-for"] ||
    "unknown";
  return String(address).split(",")[0].trim().slice(0, 100);
}

function consumeRateLimit(key, limit, windowSeconds, now = Date.now()) {
  if (rateLimits.size > 10000) {
    for (const [entryKey, entry] of rateLimits) {
      if (entry.resetAt <= now) rateLimits.delete(entryKey);
    }
  }
  const existing = rateLimits.get(key);
  if (!existing || existing.resetAt <= now) {
    rateLimits.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return true;
  }
  existing.count += 1;
  return existing.count <= limit;
}

function hasValidDemoPassword(req) {
  const match = String(req.headers.authorization || "").match(/^Bearer (.+)$/);
  return Boolean(match && hasDemoPassword() && safeEqual(match[1], process.env.DEMO_PASSWORD));
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  return leftBuffer.length === rightBuffer.length &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

module.exports = {
  applyCors,
  consumeRateLimit,
  hasDemoPassword,
  hasGeminiApiKey,
  hasValidDemoPassword,
  requestIp,
  safeEqual,
  sendJson
};
