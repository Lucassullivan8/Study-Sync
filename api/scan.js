"use strict";

const {
  applyCors,
  consumeRateLimit,
  hasValidAccessToken,
  isConfigured,
  requestIp,
  sendJson
} = require("../server/security");
const { scanSyllabus } = require("../server/scanner");

const MAX_PDF_BYTES = 3 * 1024 * 1024;
const MAX_TEXT_BYTES = 200 * 1024;

function validBase64(value) {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(value);
}

module.exports = async function handler(req, res) {
  const originAllowed = applyCors(req, res);
  if (req.method === "OPTIONS") {
    res.statusCode = originAllowed ? 204 : 403;
    return res.end();
  }
  if (!originAllowed) return sendJson(res, 403, { error: "Origin is not allowed." });
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed." });
  if (!isConfigured() || !process.env.GEMINI_API_KEY) {
    return sendJson(res, 503, { error: "The syllabus scan service is not configured." });
  }
  if (!hasValidAccessToken(req)) {
    return sendJson(res, 401, { error: "Sign in to use the syllabus scanner." });
  }

  try {
    if (!await consumeRateLimit(`scan:${requestIp(req)}`, 5, 3600)) {
      return sendJson(res, 429, { error: "Scan limit reached. Try again in about an hour." });
    }
    if (!await consumeRateLimit("scan:global", 30, 3600)) {
      return sendJson(res, 429, { error: "Demo scan capacity is reached for this hour. Try again later." });
    }
  } catch (error) {
    console.error("Scan rate-limit failure:", error.message);
    return sendJson(res, 503, { error: "The scan service is temporarily unavailable." });
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const courseName = typeof body.courseName === "string" ? body.courseName.trim().slice(0, 80) : "";
  const sourceType = ["new-syllabus", "updated-syllabus", "instructor-announcement"].includes(body.sourceType)
    ? body.sourceType
    : "new-syllabus";
  const selectedYear = Number.isInteger(body.selectedYear) &&
    body.selectedYear >= 1900 && body.selectedYear <= 2200 ? body.selectedYear : null;
  let source;

  if (body.source && body.source.kind === "pdf") {
    const base64 = body.source.base64;
    if (!validBase64(base64)) return sendJson(res, 400, { error: "The PDF data is invalid." });
    const size = Buffer.from(base64, "base64").length;
    if (size > MAX_PDF_BYTES) {
      return sendJson(res, 413, { error: "PDF files must be 3 MB or smaller." });
    }
    const pageCount = Number.isInteger(body.source.pageCount) && body.source.pageCount > 0
      ? Math.min(body.source.pageCount, 2000)
      : null;
    source = { kind: "pdf", base64, pageCount };
  } else if (body.source && body.source.kind === "text" && typeof body.source.text === "string") {
    const text = body.source.text.trim();
    if (!text) return sendJson(res, 400, { error: "The source text is empty." });
    if (Buffer.byteLength(text, "utf8") > MAX_TEXT_BYTES) {
      return sendJson(res, 413, { error: "Text documents must be 200 KB or smaller." });
    }
    source = { kind: "text", text };
  } else {
    return sendJson(res, 400, { error: "Provide a PDF or syllabus text." });
  }
  if (!courseName) return sendJson(res, 400, { error: "Enter a course name before scanning." });

  try {
    const result = await scanSyllabus({
      source,
      courseName,
      selectedYear,
      sourceType,
      apiKey: process.env.GEMINI_API_KEY
    });
    return sendJson(res, 200, result);
  } catch (error) {
    console.error("Syllabus scan failed:", error.message);
    return sendJson(res, 502, { error: error.message || "The syllabus could not be scanned." });
  }
};

module.exports.config = { maxDuration: 60 };
