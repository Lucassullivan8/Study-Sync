"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { scanSyllabus } = require("../server/scanner");

const sourceText = [
  "Project report due February 5, 2027 at 11:59 p.m. Atlantic Time (America/Halifax).",
  "March exam on March 15, 2027 at 9:00 a.m. Atlantic Time (America/Halifax).",
  "Quiz due March 20, 2027."
].join("\n");

function loadCalendarHelpers() {
  const context = {
    document: { addEventListener() {} },
    localStorage: { getItem() { return null; } },
    window: {}
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../script.js"), "utf8"),
    context
  );
  return context.window.StudySync;
}

test("keeps due-only times, explicit Halifax zone, and Project category from local scan fixtures", async () => {
  const quote = sourceText.split("\n");
  const deadlines = [
    {
      title: "Project report",
      date: "2027-02-05",
      startTime: "23:59",
      category: "Project",
      timeZone: "America/Halifax",
      quote: quote[0],
      page: null
    },
    {
      title: "March exam",
      date: "2027-03-15",
      startTime: "09:00",
      endTime: "11:00",
      category: "midterm",
      timeZone: "America/Halifax",
      quote: quote[1],
      page: null
    },
    {
      title: "Quiz",
      date: "2027-03-20",
      category: "quiz",
      quote: quote[2],
      page: null
    }
  ];
  const result = await scanSyllabus({
    source: { kind: "text", text: sourceText },
    selectedYear: null,
    sourceType: "new-syllabus",
    apiKey: "",
    modelCall: async () => ({ deadlines, missing: [], conflicts: [] })
  });
  assert.equal(result.deadlines.length, 3);
  assert.equal(result.deadlines[0].time, "23:59");
  assert.equal(result.deadlines[0].timeZone, "America/Halifax");
  assert.equal(result.deadlines[0].category, "project");
  assert.equal(result.deadlines[1].time, "09:00");
  assert.equal(result.deadlines[1].endTime, "11:00");
  assert.equal(result.deadlines[1].timeZone, "America/Halifax");
  assert.equal(result.deadlines[2].time, "");
  const helpers = loadCalendarHelpers();
  assert.equal(helpers.calendarEventLabel(result.deadlines[0]), "11:59 PM Project report");
  assert.equal(helpers.calendarEventLabel(result.deadlines[1]), "9:00 AM–11:00 AM March exam");
  assert.equal(helpers.workspaceSemesterLabel([
    { semester: "Fall", academicYear: "2027" }
  ]), "Fall 2027");
  assert.equal(helpers.workspaceSemesterLabel([
    { semester: "Fall", academicYear: "2027" },
    { semester: "Winter", academicYear: "2028" }
  ]), "Academic workspace");
});

test("exports Halifax deadlines with DST rules, an all-day event, and only the selected subset", async () => {
  const quotes = sourceText.split("\n");
  const fixtureDeadlines = [
    {
      title: "Project report", date: "2027-02-05", startTime: "23:59",
      category: "project", timeZone: "America/Halifax", quote: quotes[0], page: null
    },
    {
      title: "March exam", date: "2027-03-15", startTime: "09:00", endTime: "11:00",
      category: "midterm", timeZone: "America/Halifax", quote: quotes[1], page: null
    },
    {
      title: "Quiz", date: "2027-03-20", category: "quiz", quote: quotes[2], page: null
    }
  ];
  const scanned = await scanSyllabus({
    source: { kind: "text", text: sourceText },
    selectedYear: null,
    sourceType: "new-syllabus",
    apiKey: "",
    modelCall: async () => ({ deadlines: fixtureDeadlines, missing: [], conflicts: [] })
  });
  const events = scanned.deadlines.map((event, index) => ({
    id: `fixture-${index}`,
    title: event.title,
    course: "Local fixture course",
    date: event.date,
    time: event.time,
    endTime: event.endTime,
    timeZone: event.timeZone,
    category: event.category,
    selectedForExport: index !== 1
  }));
  const helpers = loadCalendarHelpers();
  const content = helpers.buildICSContent(events);
  const project = content.split("UID:fixture-0@studysync.local")[1].split("END:VEVENT")[0];
  assert.match(project, /DTSTART;TZID=America\/Halifax:20270205T235900/);
  assert.doesNotMatch(project, /DTEND/);

  const exam = content.split("UID:fixture-1@studysync.local")[1].split("END:VEVENT")[0];
  assert.match(exam, /DTSTART;TZID=America\/Halifax:20270315T090000/);
  assert.match(exam, /DTEND;TZID=America\/Halifax:20270315T110000/);
  assert.match(content, /TZOFFSETTO:-0300/);
  assert.match(content, /TZOFFSETTO:-0400/);

  const quiz = content.split("UID:fixture-2@studysync.local")[1].split("END:VEVENT")[0];
  assert.match(quiz, /DTSTART;VALUE=DATE:20270320/);
  assert.match(quiz, /DTEND;VALUE=DATE:20270321/);
  assert.doesNotMatch(quiz, /(?:DTSTART|DTEND):\d{8}T/);

  const selected = helpers.getSelectedEvents(events);
  const selectedContent = helpers.buildICSContent(selected);
  assert.match(selectedContent, /UID:fixture-0@studysync\.local/);
  assert.match(selectedContent, /UID:fixture-2@studysync\.local/);
  assert.doesNotMatch(selectedContent, /UID:fixture-1@studysync\.local/);
});

test("calendar controls remain explicit and dashboard privacy hash has a reveal handler", () => {
  const dashboard = fs.readFileSync(path.join(__dirname, "../dashboard.html"), "utf8");
  const script = fs.readFileSync(path.join(__dirname, "../script.js"), "utf8");
  assert.match(dashboard, /id="privacy"/);
  assert.match(script, /window\.location\.hash === "#privacy"/);
  assert.match(script, /class="calendar-event-select"[^>]*aria-label="Select /);
  assert.match(script, /class="calendar-event \$\{event\.category \|\| "other"\}" data-open-event=/);
});
