"use strict";

const crypto = require("node:crypto");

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

function isConfigured() {
  return Boolean(
    process.env.DEMO_PASSWORD &&
    process.env.DEMO_PASSWORD.length >= 12 &&
    process.env.SESSION_SECRET &&
    process.env.SESSION_SECRET.length >= 32 &&
    process.env.UPSTASH_REDIS_REST_URL &&
    process.env.UPSTASH_REDIS_REST_TOKEN
  );
}

function requestIp(req) {
  const address = req.headers["x-real-ip"] ||
    req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-forwarded-for"] ||
    "unknown";
  return String(address).split(",")[0].trim().slice(0, 100);
}

async function consumeRateLimit(key, limit, windowSeconds) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("Rate limiting is not configured.");

  const script = [
    "local count = redis.call('INCR', KEYS[1])",
    "if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end",
    "return count"
  ].join("\n");
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(["EVAL", script, "1", `studysync:${key}`, String(windowSeconds)])
  });
  if (!response.ok) throw new Error("Rate-limit service is unavailable.");
  const result = await response.json();
  if (result.error || !Number.isInteger(result.result)) {
    throw new Error("Rate-limit service returned an invalid response.");
  }
  return result.result <= limit;
}

function createAccessToken() {
  const payload = Buffer.from(JSON.stringify({
    exp: Math.floor(Date.now() / 1000) + 8 * 60 * 60
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.SESSION_SECRET)
    .update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function hasValidAccessToken(req) {
  const match = String(req.headers.authorization || "").match(/^Bearer (.+)$/);
  if (!match || !process.env.SESSION_SECRET) return false;
  const [payload, signature] = match[1].split(".");
  if (!payload || !signature) return false;
  const expected = crypto.createHmac("sha256", process.env.SESSION_SECRET)
    .update(payload).digest();
  let actual;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return false;
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return false;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return Number.isInteger(claims.exp) && claims.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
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
  createAccessToken,
  hasValidAccessToken,
  isConfigured,
  requestIp,
  safeEqual,
  sendJson
};
