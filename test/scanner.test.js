"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const {
  API_VERSION,
  MODEL,
  listModelSupportsGenerateContent,
  reconcileScans,
  scanSyllabus,
  validDate
} = require("../server/scanner");
const authHandler = require("../api/auth");
const scanHandler = require("../api/scan");

const source = {
  kind: "text",
  text: [
    "Assignment 1 is due October 2, 2026.",
    "Correction: Assignment 1 is due October 3, 2026.",
    "Quiz 1 date to be announced."
  ].join("\n")
};

function deadline(date, options = {}) {
  return {
    title: options.title || "Assignment 1",
    date,
    time: null,
    category: "assignment",
    tentative: options.tentative || false,
    quote: options.quote || `Assignment 1 is due October ${date.endsWith("-02") ? "2" : "3"}, 2026.`,
    page: null
  };
}

function result(deadlines = [], missing = [], conflicts = []) {
  return { deadlines, missing, conflicts };
}

test("validates calendar dates instead of accepting overflow dates", () => {
  assert.equal(validDate("2028-02-29"), true);
  assert.equal(validDate("2026-02-29"), false);
  assert.equal(validDate("2026-04-31"), false);
  assert.equal(validDate("2026-13-01"), false);
});

test("returns only course details supported by matching independent source citations", async () => {
  const metadataSource = {
    kind: "text",
    text: "BUS 221 — Financial Accounting\nFall Semester 2026"
  };
  const course = {
    name: { value: "Financial Accounting", quote: "Financial Accounting", page: null },
    code: { value: "BUS 221", quote: "BUS 221", page: null },
    academicYear: { value: "2026", quote: "2026", page: null },
    semester: { value: "Fall", quote: "Fall Semester", page: null }
  };
  const output = await scanSyllabus({
    source: metadataSource,
    selectedYear: null,
    sourceType: "new-syllabus",
    apiKey: "test-key-not-used",
    modelCall: async () => ({ ...result(), course })
  });
  assert.deepEqual(JSON.parse(JSON.stringify(output.course)), {
    name: { value: "Financial Accounting", citations: [{ quote: "Financial Accounting", page: null }] },
    code: { value: "BUS 221", citations: [{ quote: "BUS 221", page: null }] },
    academicYear: { value: "2026", citations: [{ quote: "2026", page: null }] },
    semester: { value: "Fall", citations: [{ quote: "Fall Semester", page: null }] }
  });

  let calls = 0;
  const inconsistent = await scanSyllabus({
    source: metadataSource,
    selectedYear: null,
    sourceType: "new-syllabus",
    apiKey: "test-key-not-used",
    modelCall: async () => {
      calls += 1;
      return {
        ...result(),
        course: {
          ...course,
          code: calls === 1
            ? course.code
            : { value: "BUS 222", quote: "BUS 221", page: null }
        }
      };
    }
  });
  assert.equal(inconsistent.course.name.value, "Financial Accounting");
  assert.equal(inconsistent.course.code, null);

  const unsupportedValue = await scanSyllabus({
    source: metadataSource,
    selectedYear: null,
    sourceType: "new-syllabus",
    apiKey: "test-key-not-used",
    modelCall: async () => ({
      ...result(),
      course: {
        ...course,
        code: { value: "BUS 222", quote: "BUS 221", page: null }
      }
    })
  });
  assert.equal(unsupportedValue.course.code, null);
});

test("checks Google's ListModels catalog for the exact model and generateContent", async () => {
  let requestedUrl;
  const found = await listModelSupportsGenerateContent("test-api-key", async (url, options) => {
    requestedUrl = new URL(url);
    assert.equal(options.headers["x-goog-api-key"], "test-api-key");
    return new Response(JSON.stringify({
      models: [{
        name: `models/${MODEL}`,
        supportedGenerationMethods: ["generateContent"]
      }]
    }), { status: 200 });
  });
  assert.equal(found, true);
  assert.equal(requestedUrl.pathname, `/${API_VERSION}/models`);

  const unsupported = await listModelSupportsGenerateContent("test-api-key", async () =>
    new Response(JSON.stringify({
      models: [{
        name: `models/${MODEL}`,
        supportedGenerationMethods: ["embedContent"]
      }]
    }), { status: 200 }));
  assert.equal(unsupported, false);
});

test("runs two independent scans and never substitutes local results on API failure", async () => {
  const calls = [];
  const output = await scanSyllabus({
    source,
    courseName: "Financial Accounting",
    selectedYear: null,
    sourceType: "new-syllabus",
    apiKey: "test-key-not-used",
    modelCall: async (_parts, _key, temperature) => {
      calls.push(temperature);
      return result([deadline("2026-10-02")]);
    }
  });
  assert.equal(calls.length, 2);
  assert.equal(output.deadlines[0].status, "verified");
  await assert.rejects(scanSyllabus({
    source,
    courseName: "Financial Accounting",
    selectedYear: null,
    sourceType: "new-syllabus",
    apiKey: "test-key-not-used",
    modelCall: async () => {
      throw new Error("Gemini unavailable");
    }
  }), /Gemini unavailable/);
});

test("uses one third request to recheck disagreements from both scans", async () => {
  let calls = 0;
  const output = await scanSyllabus({
    source,
    courseName: "Financial Accounting",
    selectedYear: null,
    sourceType: "updated-syllabus",
    apiKey: "test-key-not-used",
    modelCall: async () => {
      calls += 1;
      if (calls === 1) return result([deadline("2026-10-02")]);
      if (calls === 2) return result([deadline("2026-10-03")]);
      return result([deadline("2026-10-03")]);
    }
  });
  assert.equal(calls, 3);
  assert.equal(output.deadlines[0].status, "verified");
  assert.equal(output.deadlines[0].date, "2026-10-03");
});

test("marks matching independent scans verified with original quotation", async () => {
  const scan = result([deadline("2026-10-02")]);
  const output = await reconcileScans(scan, scan, source, () => {
    assert.fail("Matching independent scans should not need a third scan.");
  });
  assert.equal(output.deadlines[0].status, "verified");
  assert.equal(output.deadlines[0].date, "2026-10-02");
  assert.equal(output.deadlines[0].citations[0].quote, "Assignment 1 is due October 2, 2026.");
});

test("preserves explicitly supplied examination start and end times", async () => {
  const examQuote = "The midterm exam runs October 16, 2026 from 2:00 PM to 4:00 PM.";
  const exam = {
    title: "Midterm exam",
    date: "2026-10-16",
    startTime: "14:00",
    endTime: "16:00",
    category: "midterm",
    quote: examQuote,
    page: null
  };
  const output = await reconcileScans(
    result([exam]),
    result([exam]),
    { kind: "text", text: examQuote },
    () => assert.fail("Matching exams should not need a third scan.")
  );
  assert.equal(output.deadlines[0].time, "14:00");
  assert.equal(output.deadlines[0].endTime, "16:00");
});

test("keeps PDF page citations and downgrades citations outside the document", async () => {
  const pdfSource = { kind: "pdf", base64: "cGRm", pageCount: 2 };
  const pageTwo = {
    title: "Assignment 1",
    date: "2026-10-02",
    time: null,
    category: "assignment",
    tentative: false,
    quote: "Assignment 1 is due October 2, 2026.",
    page: 2
  };
  const verified = await reconcileScans(result([pageTwo]), result([pageTwo]), pdfSource, () => {
    assert.fail("Valid matching PDF page evidence should not require rechecking.");
  });
  assert.equal(verified.deadlines[0].citations[0].page, 2);

  const wrongPage = { ...pageTwo, page: 3 };
  const tentative = await reconcileScans(result([wrongPage]), result([wrongPage]), pdfSource, async () =>
    result([wrongPage]));
  assert.equal(tentative.deadlines[0].status, "tentative");
  assert.equal(tentative.deadlines[0].selected, false);
});

test("rechecks differing dates and keeps unresolved conflicts out of approval", async () => {
  const first = result([deadline("2026-10-02")]);
  const second = result([deadline("2026-10-03")]);
  const output = await reconcileScans(first, second, source, async () => result([], [], [{
    title: "Assignment 1",
    options: [deadline("2026-10-02"), deadline("2026-10-03")]
  }]));
  assert.equal(output.deadlines[0].status, "conflicting");
  assert.equal(output.deadlines[0].selected, false);
  assert.deepEqual(output.deadlines[0].options.map(option => option.date).sort(), [
    "2026-10-02", "2026-10-03"
  ]);
});

test("rechecks a date disagreement against the source before resolving it", async () => {
  const first = result([deadline("2026-10-02")]);
  const second = result([deadline("2026-10-03")]);
  const output = await reconcileScans(first, second, source, async () =>
    result([deadline("2026-10-03")]));
  assert.equal(output.deadlines[0].status, "verified");
  assert.equal(output.deadlines[0].date, "2026-10-03");
});

test("keeps explicitly tentative dates unselected for manual approval", async () => {
  const tentative = result([deadline("2026-10-02", { tentative: true })]);
  const output = await reconcileScans(tentative, tentative, source, async () =>
    result([deadline("2026-10-02", { tentative: true })]));
  assert.equal(output.deadlines[0].status, "tentative");
  assert.equal(output.deadlines[0].selected, false);
});

test("keeps conflicting times on the same date unresolved", async () => {
  const pdfText = "Midterm exam is on October 16, 2026 at 9:00 AM.";
  const sourceWithTime = { kind: "text", text: pdfText };
  const first = result([{
    title: "Midterm exam",
    date: "2026-10-16",
    time: "09:00",
    category: "midterm",
    quote: pdfText,
    page: null
  }]);
  const second = result([{
    title: "Midterm exam",
    date: "2026-10-16",
    time: "10:00",
    category: "midterm",
    quote: pdfText,
    page: null
  }]);
  const output = await reconcileScans(first, second, sourceWithTime, async () => result([], [], [{
    title: "Midterm exam",
    options: [
      { ...first.deadlines[0] },
      { ...second.deadlines[0] }
    ]
  }]));
  assert.equal(output.deadlines[0].status, "conflicting");
  assert.equal(output.deadlines[0].selected, false);
  assert.equal(output.deadlines[0].options.length, 2);
});

test("keeps both conflicting dates in the review row without a default date input", () => {
  const script = fs.readFileSync(path.join(__dirname, "../script.js"), "utf8");
  const elements = {
    "review-empty": {
      hidden: false,
      querySelector() { return { textContent: "" }; }
    },
    "review-table-wrap": { hidden: true },
    "review-table-body": {
      innerHTML: "",
      querySelectorAll() { return []; }
    }
  };
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return elements[id]; }
    },
    localStorage: { getItem() { return null; } },
    window: {}
  };
  vm.runInNewContext(script, context);
  const conflict = {
    title: "Assignment 1",
    course: "Financial Accounting",
    date: "",
    time: "",
    status: "conflicting",
    selected: false,
    options: [
      { date: "2026-10-02", time: "", citations: [{ quote: "Old due date", page: 1 }] },
      { date: "2026-10-03", time: "", citations: [{ quote: "Corrected due date", page: 2 }] }
    ]
  };
  context.window.StudySync.renderReview([conflict]);
  assert.equal(elements["review-empty"].hidden, true);
  assert.equal(elements["review-table-wrap"].hidden, false);
  assert.match(elements["review-table-body"].innerHTML, /2026-10-02/);
  assert.match(elements["review-table-body"].innerHTML, /2026-10-03/);
  assert.match(elements["review-table-body"].innerHTML, /Page 1/);
  assert.match(elements["review-table-body"].innerHTML, /Page 2/);
  assert.match(elements["review-table-body"].innerHTML, /disabled/);
  assert.doesNotMatch(elements["review-table-body"].innerHTML, /type="date"/);

  const resolved = context.window.StudySync.resolveReviewConflict(conflict, conflict.options[1]);
  assert.equal(resolved.date, "2026-10-03");
  assert.equal(resolved.status, "resolved");
  assert.equal(resolved.selected, false);
  assert.equal(resolved.citations[0].quote, "Corrected due date");
});

test("renders extracted deadlines instead of the empty state and keeps tentative events unselected", () => {
  const script = fs.readFileSync(path.join(__dirname, "../script.js"), "utf8");
  const elements = {
    "review-empty": {
      hidden: false,
      querySelector() { return { textContent: "" }; }
    },
    "review-table-wrap": { hidden: true },
    "review-table-body": {
      innerHTML: "",
      querySelectorAll() { return []; }
    }
  };
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return elements[id]; }
    },
    localStorage: { getItem() { return null; } },
    window: {}
  };
  vm.runInNewContext(script, context);
  context.window.StudySync.renderReview([
    {
      title: "Quiz 1",
      course: "Finance",
      date: "2026-10-09",
      time: "",
      endTime: "",
      status: "verified",
      selected: true,
      citations: [{ quote: "Quiz 1: October 9, 2026.", page: 2 }]
    },
    {
      title: "Assignment 2",
      course: "Finance",
      date: "2026-10-12",
      time: "",
      status: "tentative",
      selected: false,
      citations: []
    }
  ]);
  assert.equal(elements["review-empty"].hidden, true);
  assert.equal(elements["review-table-wrap"].hidden, false);
  assert.match(elements["review-table-body"].innerHTML, /Quiz 1/);
  assert.match(elements["review-table-body"].innerHTML, /Page 2/);
  assert.match(elements["review-table-body"].innerHTML, /review-status tentative/);
  const checkboxTags = elements["review-table-body"].innerHTML.match(/<input type="checkbox" class="review-select"[^>]*>/g);
  assert.equal(checkboxTags.length, 2);
  assert.match(checkboxTags[0], /checked/);
  assert.doesNotMatch(checkboxTags[1], /checked/);
  assert.match(fs.readFileSync(path.join(__dirname, "../style.css"), "utf8"),
    /\.review-empty\[hidden\].*display:\s*none\s*!important/);
});

test("exports all-day deadlines without invented times and timed exams with stated end times", () => {
  const script = fs.readFileSync(path.join(__dirname, "../script.js"), "utf8");
  const context = {
    document: { addEventListener() {} },
    localStorage: { getItem() { return null; } },
    window: {}
  };
  vm.runInNewContext(script, context);
  const content = context.window.StudySync.buildICSContent([
    { id: "all-day", date: "2026-10-02", title: "Quiz", course: "Finance" },
    { id: "exam", date: "2026-10-16", time: "14:00", endTime: "16:00", title: "Midterm", course: "Finance" },
    { id: "no-end", date: "2026-10-20", time: "09:00", title: "Office presentation", course: "Finance" }
  ]);
  const allDay = content.split("UID:all-day@studysync.local")[1].split("END:VEVENT")[0];
  assert.match(allDay, /DTSTART;VALUE=DATE:20261002/);
  assert.match(allDay, /DTEND;VALUE=DATE:20261003/);
  assert.doesNotMatch(allDay, /(?:DTSTART|DTEND):\d{8}T/);

  const exam = content.split("UID:exam@studysync.local")[1].split("END:VEVENT")[0];
  assert.match(exam, /DTSTART:20261016T140000/);
  assert.match(exam, /DTEND:20261016T160000/);

  const noEndTime = content.split("UID:no-end@studysync.local")[1].split("END:VEVENT")[0];
  assert.match(noEndTime, /DTSTART:20261020T090000/);
  assert.doesNotMatch(noEndTime, /DTEND/);
});

test("reports a deadline without a date without manufacturing one", async () => {
  const missing = result([], [{
    title: "Quiz 1",
    quote: "Quiz 1 date to be announced.",
    page: null
  }]);
  const output = await reconcileScans(missing, missing, source, () => {
    assert.fail("Matching missing-date scans should not fabricate a deadline.");
  });
  assert.equal(output.deadlines.length, 0);
  assert.equal(output.missing[0].title, "Quiz 1");
  assert.equal(output.missing[0].citations[0].quote, "Quiz 1 date to be announced.");
});

test("identifies changed dates and suppresses already-imported duplicates", () => {
  const script = fs.readFileSync(path.join(__dirname, "../script.js"), "utf8");
  const context = {
    document: { addEventListener() {} },
    localStorage: { getItem() { return null; } },
    window: {}
  };
  vm.runInNewContext(script, context);
  const identify = context.window.StudySync.identifyDeadlineChanges;
  const previous = [{
    id: "existing-event",
    course: "Financial Accounting",
    title: "Assignment 1",
    date: "2026-10-02"
  }];
  const changed = identify([{
    id: "new-event",
    course: "",
    title: "Assignment 1",
    date: "2026-10-03",
    status: "verified",
    selected: true
  }], previous, "Financial Accounting", "instructor-announcement");
  assert.equal(changed[0].changeFrom, "existing-event");
  assert.equal(changed[0].previousDate, "2026-10-02");

  const duplicate = identify([{
    id: "duplicate",
    title: "Assignment 1",
    date: "2026-10-02",
    status: "verified",
    selected: true
  }], previous, "Financial Accounting", "new-syllabus");
  assert.equal(duplicate[0].duplicateOf, "existing-event");
  assert.equal(duplicate[0].selected, false);
});

test("verifies the password on every API request without Redis or signed tokens", async t => {
  const envKeys = [
    "DEMO_PASSWORD", "GEMINI_API_KEY", "ALLOWED_ORIGINS",
    "SESSION_SECRET", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"
  ];
  const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  const originalFetch = global.fetch;
  const originalError = console.error;
  process.env.DEMO_PASSWORD = "study-sync-demo-password";
  delete process.env.SESSION_SECRET;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.GEMINI_API_KEY = "server-only-test-key";
  process.env.ALLOWED_ORIGINS = "https://lucassullivan8.github.io";
  let geminiUnavailable = false;
  let geminiCalls = 0;
  let modelListCalls = 0;
  console.error = () => {};
  global.fetch = async (url, options) => {
    const requestUrl = new URL(url);
    assert.equal(options.headers["x-goog-api-key"], process.env.GEMINI_API_KEY);
    if (requestUrl.pathname === `/${API_VERSION}/models`) {
      modelListCalls += 1;
      return new Response(JSON.stringify({
        models: [{
          name: `models/${MODEL}`,
          supportedGenerationMethods: ["generateContent"]
        }]
      }), { status: 200 });
    }
    assert.equal(requestUrl.pathname, `/${API_VERSION}/models/${MODEL}:generateContent`);
    geminiCalls += 1;
    if (geminiUnavailable) return new Response("quota exceeded", { status: 429 });
    const scanResult = result([deadline("2026-10-02")]);
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(scanResult) }] } }]
    }), { status: 200 });
  };
  t.after(() => {
    global.fetch = originalFetch;
    console.error = originalError;
    envKeys.forEach(key => {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    });
  });

  async function invoke(handler, req) {
    const headers = {};
    const response = {
      statusCode: 0,
      setHeader(name, value) { headers[name] = value; },
      end(body) { this.body = body; }
    };
    await handler(req, response);
    return { ...response, headers, json: JSON.parse(response.body || "{}") };
  }
  const origin = "https://lucassullivan8.github.io";
  const requestHeaders = { origin, "x-real-ip": "198.51.100.10" };
  const incorrectLogin = await invoke(authHandler, {
    method: "POST",
    headers: { ...requestHeaders, authorization: "Bearer incorrect-password" }
  });
  assert.equal(incorrectLogin.statusCode, 401);
  const login = await invoke(authHandler, {
    method: "POST",
    headers: { ...requestHeaders, authorization: `Bearer ${process.env.DEMO_PASSWORD}` }
  });
  assert.equal(login.statusCode, 200);
  assert.equal(login.headers["Access-Control-Allow-Origin"], origin);
  assert.equal(login.json.authorized, true);
  assert.equal(Object.hasOwn(login.json, "token"), false);
  const request = {
    method: "POST",
    headers: requestHeaders,
    body: {
      source: { kind: "text", text: source.text },
      sourceType: "new-syllabus"
    }
  };
  const unauthorizedScan = await invoke(scanHandler, request);
  assert.equal(unauthorizedScan.statusCode, 401);
  assert.equal(geminiCalls, 0);

  request.headers.authorization = `Bearer ${process.env.DEMO_PASSWORD}`;
  const successfulScan = await invoke(scanHandler, request);
  assert.equal(successfulScan.statusCode, 200);
  assert.equal(successfulScan.json.deadlines[0].date, "2026-10-02");
  assert.equal(successfulScan.json.course.name, null);
  assert.equal(geminiCalls, 2);
  assert.equal(modelListCalls, 1);

  geminiUnavailable = true;
  const failedScan = await invoke(scanHandler, request);
  assert.equal(failedScan.statusCode, 502);
  assert.equal(Object.hasOwn(failedScan.json, "deadlines"), false);
});

test("applies a lightweight per-instance limit to repeated login attempts", async t => {
  const previousPassword = process.env.DEMO_PASSWORD;
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  process.env.DEMO_PASSWORD = "study-sync-demo-password";
  process.env.ALLOWED_ORIGINS = "https://lucassullivan8.github.io";
  t.after(() => {
    if (previousPassword === undefined) delete process.env.DEMO_PASSWORD;
    else process.env.DEMO_PASSWORD = previousPassword;
    if (previousOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = previousOrigins;
  });

  async function attempt() {
    const response = {
      statusCode: 0,
      setHeader() {},
      end(body) { this.body = body; }
    };
    await authHandler({
      method: "POST",
      headers: {
        origin: "https://lucassullivan8.github.io",
        "x-real-ip": "203.0.113.89",
        authorization: "Bearer wrong-password"
      }
    }, response);
    return response.statusCode;
  }

  for (let attemptNumber = 0; attemptNumber < 10; attemptNumber++) {
    assert.equal(await attempt(), 401);
  }
  assert.equal(await attempt(), 429);
});
