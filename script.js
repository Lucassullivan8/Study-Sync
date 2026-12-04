(() => {
  "use strict";

  const STORAGE_KEY = "studySyncData";
  const FREE_UPLOADS = 2;
  const API_BASE_URL = "https://studysyncbsad281.vercel.app";
  const SAMPLE_SYLLABI = {
    "Financial Accounting": `FINANCIAL ACCOUNTING - BUS 221
Fall 2026
Assignment 1 is due September 18, 2026 at 11:59 PM.
Quiz 1: October 2, 2026.
Midterm examination on October 16, 2026 from 2:00 PM to 4:00 PM.
Group project presentation November 6, 2026.
Final exam: December 12, 2026 at 9:00 AM.`,
    "Finance": `FINANCE - BUS 251
Fall 2026
Problem set 1 due September 25, 2026.
Quiz on October 9, 2026.
Midterm exam: October 23, 2026.
Group project is due November 20, 2026.
Final examination: December 15, 2026.`,
    "Technology Management": `TECHNOLOGY MANAGEMENT - BUS 281
Fall 2026
Case assignment due September 30, 2026 at 5:00 PM.
Quiz 1 scheduled for October 7, 2026.
Midterm presentation: October 28, 2026.
Group project due November 18, 2026.
Final exam is December 10, 2026 at 1:00 PM.`
  };

  const defaultData = () => ({
    courses: [],
    courseDetails: [],
    events: [],
    syllabiProcessed: 0,
    uploadHistory: [],
    paymentRecords: []
  });

  let data = loadData();
  let pendingSource = null;
  let pendingIsSample = false;
  let pendingPaymentApproved = false;
  let reviewEvents = [];
  let detectedCourse = { name: "", code: "", academicYear: "", semester: "" };
  let detectedCourseEvidence = {};
  let sourceTypeBeforeMatch = "new-syllabus";
  let courseMatchWasAutomatic = false;
  let calendarDate = new Date();
  let calendarMonthFilters = new Set();

  function loadData() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!stored) return defaultData();
      return {
        ...defaultData(),
        ...stored,
        courses: Array.isArray(stored.courses) ? stored.courses : [],
        courseDetails: Array.isArray(stored.courseDetails) ? stored.courseDetails : [],
        events: Array.isArray(stored.events) ? stored.events : [],
        uploadHistory: Array.isArray(stored.uploadHistory) ? stored.uploadHistory : [],
        paymentRecords: Array.isArray(stored.paymentRecords) ? stored.paymentRecords : []
      };
    } catch (_) {
      return defaultData();
    }
  }

  function saveData() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function uid(prefix = "id") {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function showToast(message) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove("show"), 3200);
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    })[char]);
  }

  function initNavigation() {
    document.querySelectorAll(".sidebar-link[data-target]").forEach(button => {
      button.addEventListener("click", () => showSection(button.dataset.target));
    });
    const quickUpload = document.getElementById("quick-upload");
    if (quickUpload) quickUpload.addEventListener("click", () => showSection("upload"));
    const quickDropzone = document.getElementById("quick-dropzone");
    if (quickDropzone) quickDropzone.addEventListener("click", () => showSection("upload"));
    const viewCalendar = document.getElementById("view-calendar");
    if (viewCalendar) viewCalendar.addEventListener("click", () => showSection("calendar"));
  }

  function showSection(id) {
    document.querySelectorAll(".dashboard-section").forEach(section => {
      section.hidden = section.id !== id;
    });
    document.querySelectorAll(".sidebar-link[data-target]").forEach(button => {
      button.classList.toggle("active", button.dataset.target === id);
    });
  }

  function workspaceSemesterLabel(courseDetails) {
    const semesters = [...new Set(courseDetails
      .map(course => {
        const semester = typeof course.semester === "string" ? course.semester.trim() : "";
        const year = typeof course.academicYear === "string" || Number.isInteger(course.academicYear)
          ? String(course.academicYear).trim()
          : "";
        return [semester, year].filter(Boolean).join(" ");
      })
      .filter(Boolean))];
    return semesters.length === 1 ? semesters[0] : "Academic workspace";
  }

  function renderWorkspaceSemester() {
    const label = workspaceSemesterLabel(data.courseDetails);
    const upperLabel = label.toUpperCase();
    const workspace = document.getElementById("workspace-semester");
    const status = document.getElementById("semester-status-label");
    const mark = document.getElementById("workspace-mark");
    const overview = document.getElementById("overview-semester");
    if (workspace) workspace.textContent = label;
    if (status) status.textContent = upperLabel;
    if (mark) mark.textContent = label === "Academic workspace" ? "A" : label.charAt(0).toUpperCase();
    if (overview) overview.textContent = `YOUR ${upperLabel}`;
  }

  function normalizeCourseValue(value) {
    return comparisonText(value);
  }

  function metadataValue(course, field) {
    const item = course && course[field];
    return item && typeof item.value === "string" || item && Number.isInteger(item.value)
      ? String(item.value)
      : "";
  }

  function courseInfoFromResult(course) {
    return {
      name: metadataValue(course, "name"),
      code: metadataValue(course, "code"),
      academicYear: metadataValue(course, "academicYear"),
      semester: metadataValue(course, "semester")
    };
  }

  function findExistingCourse(course) {
    const name = normalizeCourseValue(course.name);
    const code = normalizeCourseValue(course.code);
    const details = data.courseDetails.find(item =>
      (code && normalizeCourseValue(item.code) === code) ||
      (name && normalizeCourseValue(item.name) === name)
    );
    if (details) return details;
    if (name) {
      const existingName = data.courses.find(item => normalizeCourseValue(item) === name);
      if (existingName) return { name: existingName, code: "" };
    }
    return null;
  }

  function renderCourseDetails() {
    const panel = document.getElementById("course-details");
    if (!panel) return;
    panel.hidden = false;
    for (const field of ["name", "code", "academicYear", "semester"]) {
      const input = document.getElementById(field === "name" ? "course-name" :
        field === "academicYear" ? "course-year" : `course-${field}`);
      if (input) {
        input.value = detectedCourse[field] || "";
        input.placeholder = detectedCourse[field]
          ? ""
          : field === "name" ? "Not identified — needed to add deadlines" : "Not identified — add if known";
        const evidence = detectedCourseEvidence[field];
        input.title = evidence && Array.isArray(evidence.citations)
          ? evidence.citations.map(citation => citation.quote).filter(Boolean).join(" / ")
          : "";
      }
      const label = input && input.closest(".metadata-field");
      if (label) label.classList.toggle("needs-info", !detectedCourse[field]);
    }
    const match = findExistingCourse(detectedCourse);
    const title = document.getElementById("course-match-title");
    const note = document.getElementById("course-match-note");
    const badge = document.getElementById("course-source-badge");
    if (title) title.textContent = match ? "Existing course found" : "Check the course details";
    if (note) note.textContent = match
      ? "This looks like a course already in your calendar. Review the changed dates below."
      : "We filled in what the syllabus clearly states. Correct or add anything missing.";
    if (badge) badge.textContent = match ? "MATCHED TO YOUR CALENDAR" : "FROM YOUR SYLLABUS";
    const missing = [];
    if (!detectedCourse.name) missing.push("course name");
    if (!detectedCourse.code) missing.push("course code");
    if (!detectedCourse.academicYear) missing.push("academic year");
    if (!detectedCourse.semester) missing.push("semester");
    const message = document.getElementById("course-missing-note");
    if (message) message.textContent = missing.length
      ? `Not clear in the document: ${missing.join(", ")}. Add any details you know; course name is needed before adding deadlines.`
      : "Course details were identified in the syllabus. Check them before approving.";
    const sourceType = document.getElementById("source-type");
    if (sourceType) {
      if (match && sourceType.value === "new-syllabus") {
        sourceTypeBeforeMatch = "new-syllabus";
        sourceType.value = "updated-syllabus";
        courseMatchWasAutomatic = true;
      } else if (!match && courseMatchWasAutomatic) {
        sourceType.value = sourceTypeBeforeMatch;
        courseMatchWasAutomatic = false;
      }
    }
  }

  function saveCourseDetails() {
    const name = detectedCourse.name.trim();
    if (!name) return;
    const record = {
      name,
      code: detectedCourse.code.trim(),
      academicYear: detectedCourse.academicYear.trim(),
      semester: detectedCourse.semester.trim()
    };
    const index = data.courseDetails.findIndex(item =>
      (record.code && normalizeCourseValue(item.code) === normalizeCourseValue(record.code)) ||
      normalizeCourseValue(item.name) === normalizeCourseValue(record.name)
    );
    if (index >= 0) data.courseDetails[index] = record;
    else data.courseDetails.push(record);
  }

  function initAcademicYear() {
    const select = document.getElementById("academic-year");
    if (!select) return;
    const currentYear = new Date().getFullYear();
    for (let year = currentYear - 2; year <= currentYear + 4; year++) {
      const option = document.createElement("option");
      option.value = String(year);
      option.textContent = String(year);
      select.appendChild(option);
    }
  }

  function initUpload() {
    const fileInput = document.getElementById("file-input");
    const dropzone = document.getElementById("dropzone");
    const browse = document.getElementById("browse-files");
    if (!fileInput || !dropzone) return;

    browse.addEventListener("click", event => {
      event.stopPropagation();
      fileInput.click();
    });
    dropzone.addEventListener("click", event => {
      if (event.target !== browse) fileInput.click();
    });
    dropzone.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        fileInput.click();
      }
    });
    fileInput.addEventListener("change", () => {
      if (fileInput.files[0]) {
        const sourceType = document.getElementById("source-type");
        if (sourceType.value === "instructor-announcement") sourceType.value = "new-syllabus";
        const announcementOption = document.querySelector(".announcement-option");
        if (announcementOption) announcementOption.open = false;
        handleFile(fileInput.files[0]);
      }
    });
    ["dragenter", "dragover"].forEach(type => dropzone.addEventListener(type, event => {
      event.preventDefault();
      dropzone.classList.add("dragging");
    }));
    ["dragleave", "drop"].forEach(type => dropzone.addEventListener(type, event => {
      event.preventDefault();
      dropzone.classList.remove("dragging");
    }));
    dropzone.addEventListener("drop", event => {
      const file = event.dataTransfer.files[0];
      if (file) {
        const sourceType = document.getElementById("source-type");
        if (sourceType.value === "instructor-announcement") sourceType.value = "new-syllabus";
        const announcementOption = document.querySelector(".announcement-option");
        if (announcementOption) announcementOption.open = false;
        handleFile(file);
      }
    });

    document.getElementById("sample-syllabus").addEventListener("click", loadSample);
    document.getElementById("process-syllabus").addEventListener("click", processSource);
    const announcementOption = document.querySelector(".announcement-option");
    if (announcementOption) announcementOption.addEventListener("toggle", () => {
      if (announcementOption.open && !pendingIsSample) {
        document.getElementById("source-type").value = "instructor-announcement";
      } else if (!announcementOption.open &&
        document.getElementById("source-type").value === "instructor-announcement") {
        document.getElementById("source-type").value = "new-syllabus";
      }
    });
    document.getElementById("pasted-text").addEventListener("input", () => {
      if (pendingIsSample) {
        pendingIsSample = false;
        pendingSource = null;
      }
    });

    const reset = document.getElementById("reset-demo");
    if (reset) reset.addEventListener("click", () => {
      if (confirm("Reset the demo? This will clear all locally saved courses, deadlines, uploads, and payment records.")) {
        data = defaultData();
        saveData();
        reviewEvents = [];
        pendingSource = null;
        pendingPaymentApproved = false;
        renderAll();
        showToast("Demo reset. Two free uploads restored.");
      }
    });
  }

  function handleFile(file) {
    const status = document.getElementById("file-status");
    if (pendingIsSample) document.getElementById("pasted-text").value = "";
    pendingSource = null;
    pendingIsSample = false;
    const name = file.name.toLowerCase();
    if (!name.endsWith(".pdf") && !name.endsWith(".txt")) {
      status.textContent = "Unsupported file. Please choose a PDF or TXT file.";
      status.style.color = "var(--danger)";
      document.getElementById("file-input").value = "";
      return;
    }
    const maxBytes = name.endsWith(".pdf") ? 3 * 1024 * 1024 : 200 * 1024;
    if (file.size > maxBytes) {
      status.textContent = name.endsWith(".pdf")
        ? "File is too large. Please choose a PDF no larger than 3 MB."
        : "File is too large. Please choose a text file no larger than 200 KB.";
      status.style.color = "var(--danger)";
      document.getElementById("file-input").value = "";
      return;
    }
    status.style.color = "";
    status.textContent = `Selected: ${file.name} — processing document...`;
    pendingSource = { kind: "file", file };
    pendingIsSample = false;
  }

  function loadSample() {
    const courseSelect = Object.keys(SAMPLE_SYLLABI);
    const courseName = courseSelect[Math.floor(Math.random() * courseSelect.length)];
    document.getElementById("pasted-text").value = SAMPLE_SYLLABI[courseName];
    pendingSource = { kind: "text", text: SAMPLE_SYLLABI[courseName] };
    pendingIsSample = true;
    document.getElementById("file-status").textContent = `Sample ready: ${courseName}`;
    document.getElementById("source-type").value = "new-syllabus";
    const announcementOption = document.querySelector(".announcement-option");
    if (announcementOption) announcementOption.open = true;
    showToast("Sample syllabus loaded.");
  }

  async function processSource() {
    const pasted = document.getElementById("pasted-text");
    const status = document.getElementById("file-status");
    let text = pasted.value.trim();
    let source = text ? { kind: "text", text } : null;
    const file = pendingSource && pendingSource.kind === "file" ? pendingSource.file : null;
    if (file) {
      const isPdf = file.name.toLowerCase().endsWith(".pdf");
      source = isPdf ? { kind: "pdf", base64: "", pageCount: null } : null;
    }

    if (!source && !file) {
      status.textContent = "Add a PDF, TXT file, or paste syllabus text before processing.";
      status.style.color = "var(--danger)";
      return;
    }

    const sourceType = document.getElementById("source-type").value;
    const countsAsSyllabus = sourceType !== "instructor-announcement" && !pendingIsSample;
    if (countsAsSyllabus && !pendingPaymentApproved && data.syllabiProcessed >= FREE_UPLOADS) {
      openPaymentModal();
      return;
    }

    status.style.color = "";
    status.textContent = "Running two independent AI scans and checking discrepancies...";
    const processButton = document.getElementById("process-syllabus");
    processButton.disabled = true;
    reviewEvents = [];
    detectedCourse = { name: "", code: "", academicYear: "", semester: "" };
    detectedCourseEvidence = {};
    courseMatchWasAutomatic = false;
    const courseDetailsPanel = document.getElementById("course-details");
    if (courseDetailsPanel) courseDetailsPanel.hidden = true;
    const uploadLayout = typeof document.querySelector === "function"
      ? document.querySelector(".upload-layout")
      : null;
    if (uploadLayout) uploadLayout.classList.remove("has-results");
    renderReview();

    try {
      if (file) {
        if (file.name.toLowerCase().endsWith(".pdf")) {
          if (file.size > 3 * 1024 * 1024) throw new Error("PDF files must be 3 MB or smaller.");
          const pageCount = await extractPdfPageCount(file);
          source = {
            kind: "pdf",
            base64: await fileToBase64(file),
            pageCount
          };
        } else {
          if (file.size > 200 * 1024) throw new Error("Text files must be 200 KB or smaller.");
          text = await file.text();
          source = { kind: "text", text };
        }
      }

      if (pendingIsSample && pendingSource) source = { kind: "text", text: pendingSource.text };
      const yearSelect = document.getElementById("academic-year");
      const selectedYear = yearSelect.value ? Number(yearSelect.value) : null;
      const response = await fetch(`${API_BASE_URL}/api/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, selectedYear, sourceType })
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error(response.ok
          ? "The scan service returned an unreadable response. Please try again."
          : "The scan service is unavailable. Please try again later.");
      }
      if (!response.ok) {
        throw new Error(result && typeof result.error === "string"
          ? result.error
          : "The syllabus could not be scanned.");
      }
      if (!result || typeof result !== "object" || !Array.isArray(result.deadlines)) {
        throw new Error("The scan service returned an incomplete response. Please try again.");
      }

      detectedCourse = courseInfoFromResult(result.course);
      detectedCourseEvidence = result.course || {};
      renderCourseDetails();
      const courseName = detectedCourse.name;
      const resolvedSourceType = document.getElementById("source-type").value;
      reviewEvents = (result.deadlines || []).map(event => ({
        ...event,
        course: courseName,
        selected: Boolean(event.selected),
        citations: Array.isArray(event.citations) ? event.citations : []
      }));
      applyExistingDeadlineChanges(reviewEvents, courseName, resolvedSourceType);
      renderScanNotices(result.missing || []);
      renderReview();
      status.textContent = "Scan complete. Check the course details and source evidence before adding deadlines.";
      showToast(reviewEvents.length ? `${reviewEvents.length} deadline(s) ready for review.` : "No dated deadlines found. See the scan notes.");
      const reviewPanel = document.querySelector(".review-panel");
      if (reviewPanel) {
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        setTimeout(() => reviewPanel.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" }), 80);
      }
    } catch (error) {
      status.textContent = error.message || "The document could not be processed.";
      status.style.color = "var(--danger)";
      reviewEvents = [];
      detectedCourse = { name: "", code: "", academicYear: "", semester: "" };
      detectedCourseEvidence = {};
      renderScanNotices([]);
      renderReview();
    } finally {
      processButton.disabled = false;
    }
  }

  async function extractPdfPageCount(file) {
    if (!window.pdfjsLib) return null;
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const buffer = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buffer }).promise;
    return pdf.numPages;
  }

  async function fileToBase64(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
  }

  function renderReview(events = reviewEvents) {
    const empty = document.getElementById("review-empty");
    const wrap = document.getElementById("review-table-wrap");
    const body = document.getElementById("review-table-body");
    if (!body) return;
    const uploadLayout = typeof document.querySelector === "function"
      ? document.querySelector(".upload-layout")
      : null;
    const courseDetails = document.getElementById("course-details");
    if (uploadLayout && courseDetails && !courseDetails.hidden) uploadLayout.classList.add("has-results");
    if (!events.length) {
      empty.hidden = false;
      wrap.hidden = true;
      empty.querySelector("h3").textContent = "No dated deadlines found";
      empty.querySelector("p").textContent = "Review the scan notes below. No dates were added automatically.";
      return;
    }
    empty.hidden = true;
    wrap.hidden = false;
    body.innerHTML = events.map((event, index) => {
      const status = event.duplicateOf ? "duplicate" : event.status || "tentative";
      const citations = event.citations || [];
      const citationMarkup = list => list.length
        ? list.map(citation => `<blockquote>“${escapeHTML(citation.quote)}”${citation.page ? ` <strong>· Page ${citation.page}</strong>` : ""}</blockquote>`).join("")
        : "<p>No source quotation could be verified.</p>";
      const evidence = event.options
        ? `<label class="conflict-resolution">Choose the date supported by the source<select class="review-conflict-choice" data-index="${index}" aria-label="Choose a date to resolve the conflict"><option value="">Choose a date to resolve</option>${event.options.map((option, optionIndex) => `<option value="${optionIndex}">${escapeHTML(option.date)}${option.time ? ` · ${escapeHTML(formatTime(option.time))}` : ""}${option.endTime ? `–${escapeHTML(formatTime(option.endTime))}` : ""}</option>`).join("")}</select></label>${event.options.map(option => `<div class="conflict-evidence"><strong>${escapeHTML(option.date)}${option.time ? ` · ${escapeHTML(formatTime(option.time))}` : ""}${option.endTime ? `–${escapeHTML(formatTime(option.endTime))}` : ""}</strong>${citationMarkup(option.citations || [])}</div>`).join("")}`
        : citationMarkup(citations);
      const changeNote = event.changeFrom
        ? `<span class="change-note">Updates ${escapeHTML(event.previousDate)} → ${escapeHTML(event.date)}</span>`
        : event.duplicateOf
          ? '<span class="change-note">Already in calendar</span>'
          : "";
      const dateField = event.status === "conflicting"
        ? `<div class="conflicting-date-list">${(event.options || []).map(option =>
          `<span>${escapeHTML(option.date)}</span>`
        ).join("")}</div>`
        : `<input type="date" class="review-date" data-index="${index}" value="${escapeHTML(event.date || "")}" aria-label="Event date">`;
      const statusLabel = {
        verified: "Verified by both scans",
        tentative: "Check this date",
        conflicting: "Conflicting dates",
        duplicate: "Already on calendar",
        resolved: "Conflict resolved"
      }[status] || "Review this date";
      return `<article class="deadline-card ${escapeHTML(status)}">
        <div class="deadline-card-heading">
          <label class="deadline-select"><input type="checkbox" class="review-select" data-index="${index}" ${event.selected && status !== "conflicting" ? "checked" : ""} ${status === "conflicting" ? "disabled" : ""} aria-label="Select ${escapeHTML(event.title)}"><span>Select</span></label>
          <label class="deadline-title-field"><span>DEADLINE</span><input type="text" class="review-title" data-index="${index}" value="${escapeHTML(event.title)}" aria-label="Event title"></label>
          <span class="review-status ${escapeHTML(status)}">${escapeHTML(statusLabel)}</span>
          ${changeNote}
          <button class="row-delete" type="button" data-delete-index="${index}" aria-label="Remove ${escapeHTML(event.title)}">×</button>
        </div>
        <div class="deadline-edit-grid">
          <label><span>DATE</span>${dateField}</label>
          <label><span>START TIME</span><input type="time" class="review-time" data-index="${index}" value="${escapeHTML(event.time || "")}" aria-label="Start time"></label>
          <label><span>END TIME</span><input type="time" class="review-end-time" data-index="${index}" value="${escapeHTML(event.endTime || "")}" aria-label="End time"></label>
          <label><span>TYPE</span><select class="review-category" data-index="${index}" aria-label="Event category">${categoryOptions(event.category)}</select></label>
        </div>
        <div class="evidence-cell"><span class="evidence-heading">SOURCE EVIDENCE</span>${evidence}</div>
      </article>`;
    }).join("");

    body.querySelectorAll(".review-select").forEach(input => input.addEventListener("change", () => {
      reviewEvents[Number(input.dataset.index)].selected = input.checked;
    }));
    body.querySelectorAll(".review-title").forEach(input => input.addEventListener("change", () => {
      const event = reviewEvents[Number(input.dataset.index)];
      event.title = input.value.trim();
      refreshReviewMatch(event);
      renderReview();
    }));
    body.querySelectorAll(".review-date").forEach(input => input.addEventListener("change", () => {
      const event = reviewEvents[Number(input.dataset.index)];
      event.date = input.value;
      refreshReviewMatch(event);
      renderReview();
    }));
    body.querySelectorAll(".review-time").forEach(input => input.addEventListener("change", () => {
      reviewEvents[Number(input.dataset.index)].time = input.value;
    }));
    body.querySelectorAll(".review-end-time").forEach(input => input.addEventListener("change", () => {
      reviewEvents[Number(input.dataset.index)].endTime = input.value;
    }));
    body.querySelectorAll(".review-category").forEach(input => input.addEventListener("change", () => {
      reviewEvents[Number(input.dataset.index)].category = input.value;
    }));
    body.querySelectorAll(".review-conflict-choice").forEach(input => input.addEventListener("change", () => {
      if (input.value === "") return;
      const event = reviewEvents[Number(input.dataset.index)];
      const option = event.options[Number(input.value)];
      if (!option) return;
      resolveReviewConflict(event, option);
      refreshReviewMatch(event);
      renderReview();
    }));
    body.querySelectorAll("[data-delete-index]").forEach(button => button.addEventListener("click", () => {
      reviewEvents.splice(Number(button.dataset.deleteIndex), 1);
      renderReview();
    }));
  }

  function resolveReviewConflict(event, option) {
    event.date = option.date;
    event.time = option.time || "";
    event.endTime = option.endTime || "";
    event.citations = option.citations || [];
    delete event.options;
    event.status = "resolved";
    event.manuallyResolved = true;
    event.selected = false;
    return event;
  }

  function renderScanNotices(missing) {
    const container = document.getElementById("scan-notices");
    if (!container) return;
    container.innerHTML = missing.map(item => {
      const citations = (item.citations || []).map(citation =>
        `“${escapeHTML(citation.quote)}”${citation.page ? ` · p. ${citation.page}` : ""}`
      ).join(" / ");
      return `<p>No date identified for <strong>${escapeHTML(item.title)}</strong>. ${citations || "Check the source and add the date manually if known."}</p>`;
    }).join("");
  }

  function comparisonText(value) {
    return String(value || "").normalize("NFKC").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  }

  function identifyDeadlineChanges(events, existingEvents, course, sourceType) {
    const normalizedCourse = comparisonText(course);
    return events.map(event => {
      event.course = course;
      if (!event.date || event.status === "conflicting") return event;
      const candidates = existingEvents.filter(item =>
        comparisonText(item.course) === normalizedCourse &&
        (comparisonText(item.title) === comparisonText(event.title) ||
          comparisonText(item.title).includes(comparisonText(event.title)) ||
          comparisonText(event.title).includes(comparisonText(item.title)))
      );
      const exactMatches = candidates.filter(item =>
        comparisonText(item.title) === comparisonText(event.title)
      );
      const possibleMatches = exactMatches.length ? exactMatches : candidates;
      const existing = possibleMatches.find(item => item.date === event.date) ||
        (possibleMatches.length === 1 ? possibleMatches[0] : null);
      if (!existing) return event;
      if (existing.date === event.date) {
        event.duplicateOf = existing.id;
        event.selected = false;
      } else if (sourceType === "updated-syllabus" || sourceType === "instructor-announcement") {
        event.changeFrom = existing.id;
        event.previousDate = existing.date;
      }
      return event;
    });
  }

  function validISODate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
    if (!match) return false;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return date.getUTCFullYear() === Number(match[1]) &&
      date.getUTCMonth() === Number(match[2]) - 1 &&
      date.getUTCDate() === Number(match[3]);
  }

  function applyExistingDeadlineChanges(events, course, sourceType) {
    if (!course.trim()) return;
    events.forEach(event => {
      event.course = course;
      refreshReviewMatch(event, sourceType);
      if (event.status === "verified") event.selected = !event.duplicateOf;
      if (event.status === "tentative") event.selected = false;
    });
  }

  function refreshReviewMatch(event, sourceType = document.getElementById("source-type").value) {
    delete event.duplicateOf;
    delete event.changeFrom;
    delete event.previousDate;
    if (event.date && event.status !== "conflicting") {
      identifyDeadlineChanges([event], data.events, event.course, sourceType);
    }
    if (event.duplicateOf) event.selected = false;
  }

  function categoryOptions(selected) {
    const categories = ["assignment","midterm","final","quiz","project","presentation","other"];
    const labels = { assignment:"Assignment",midterm:"Midterm",final:"Final exam",quiz:"Quiz",project:"Project",presentation:"Presentation",other:"Other" };
    return categories.map(category => `<option value="${category}" ${category === selected ? "selected" : ""}>${labels[category]}</option>`).join("");
  }

  function initReviewActions() {
    const metadataFields = {
      "course-name": "name",
      "course-code": "code",
      "course-year": "academicYear",
      "course-semester": "semester"
    };
    Object.entries(metadataFields).forEach(([id, field]) => {
      const input = document.getElementById(id);
      if (!input) return;
      input.addEventListener("input", () => {
        detectedCourse[field] = input.value.trim();
        renderCourseDetails();
        applyExistingDeadlineChanges(reviewEvents, detectedCourse.name, document.getElementById("source-type").value);
        reviewEvents.forEach(event => { event.course = detectedCourse.name; });
        renderReview();
      });
    });

    const sourceType = document.getElementById("source-type");
    if (sourceType) sourceType.addEventListener("change", () => {
      applyExistingDeadlineChanges(reviewEvents, detectedCourse.name, sourceType.value);
      renderReview();
    });

    const selectAll = document.getElementById("select-all");
    if (selectAll) selectAll.addEventListener("change", () => {
      document.querySelectorAll(".review-select").forEach(input => {
        const event = reviewEvents[Number(input.dataset.index)];
        const canSelect = event.status !== "conflicting" && !event.duplicateOf && Boolean(event.date);
        input.checked = selectAll.checked && canSelect;
        event.selected = input.checked;
      });
    });
    const add = document.getElementById("add-deadline");
    if (add) add.addEventListener("click", () => {
      reviewEvents.push({
        id: uid("review"), course: detectedCourse.name.trim(),
        title: "New deadline", date: "", time: "", category: "assignment",
        status: "tentative", citations: [], selected: false
      });
      renderReview();
    });
    const approve = document.getElementById("approve-events");
    if (approve) approve.addEventListener("click", approveReviewEvents);
  }

  function approveReviewEvents() {
    const selected = reviewEvents.filter(event => event.selected);
    if (!selected.length) {
      showToast("Select at least one deadline to approve.");
      return;
    }
    if (selected.some(event => event.status === "conflicting")) {
      showToast("Resolve each conflicting date manually before approving it.");
      return;
    }
    if (selected.some(event => event.duplicateOf)) {
      showToast("Already-added deadlines cannot be imported twice.");
      return;
    }
    if (!detectedCourse.name.trim()) {
      showToast("Add the course name in Course details before approving deadlines.");
      document.getElementById("course-name").focus();
      return;
    }
    const invalid = selected.find(event => !event.title.trim() || !validISODate(event.date));
    if (invalid) {
      showToast("Each selected deadline needs a title and a valid date.");
      return;
    }
    selected.forEach(event => {
      if (event.changeFrom) {
        data.events = data.events.filter(existing => existing.id !== event.changeFrom);
      }
      const duplicate = data.events.some(existing =>
        comparisonText(existing.course) === comparisonText(event.course) &&
        comparisonText(existing.title) === comparisonText(event.title) &&
        existing.date === event.date
      );
      if (duplicate) return;
      data.events.push({
        id: uid("event"), course: event.course.trim(), title: event.title.trim(),
        date: event.date, time: event.time || "", endTime: event.endTime || "",
        timeZone: event.timeZone || "", category: event.category,
        verificationStatus: event.status, citations: event.citations || []
      });
      if (!data.courses.includes(event.course.trim())) data.courses.push(event.course.trim());
    });

    const sourceType = document.getElementById("source-type").value;
    if (!pendingIsSample && sourceType !== "instructor-announcement") {
      data.syllabiProcessed += 1;
    }
    data.uploadHistory.push({
      name: pendingSource && pendingSource.file ? pendingSource.file.name :
        sourceType === "instructor-announcement" ? "Instructor announcement" : "Pasted syllabus",
      course: detectedCourse.name.trim(),
      courseCode: detectedCourse.code.trim(),
      academicYear: detectedCourse.academicYear ? Number(detectedCourse.academicYear) : null,
      semester: detectedCourse.semester.trim(),
      sourceType,
      date: new Date().toISOString(),
      status: "approved"
    });
    saveCourseDetails();
    saveData();
    reviewEvents = [];
    pendingSource = null;
    pendingIsSample = false;
    pendingPaymentApproved = false;
    document.getElementById("pasted-text").value = "";
    document.getElementById("file-input").value = "";
    document.getElementById("file-status").textContent = "No file selected";
    renderScanNotices([]);
    document.getElementById("review-empty").hidden = false;
    document.getElementById("review-empty").querySelector("h3").textContent = "Your results will appear here.";
    document.getElementById("review-empty").querySelector("p").textContent = "Scan a syllabus to see the identified course details and every deadline, with its source evidence.";
    document.getElementById("review-table-wrap").hidden = true;
    document.getElementById("course-details").hidden = true;
    detectedCourse = { name: "", code: "", academicYear: "", semester: "" };
    detectedCourseEvidence = {};
    courseMatchWasAutomatic = false;
    document.querySelector(".upload-layout").classList.remove("has-results");
    renderAll();
    showToast(`${selected.length} deadline(s) approved for your calendar.`);
  }

  function openPaymentModal() {
    document.getElementById("payment-modal").hidden = false;
  }

  function closeModal(modal) {
    modal.hidden = true;
  }

  function initModals() {
    document.querySelectorAll("[data-close-modal]").forEach(button => {
      button.addEventListener("click", () => closeModal(button.closest(".modal-backdrop")));
    });
    document.getElementById("cancel-payment").addEventListener("click", () => {
      closeModal(document.getElementById("payment-modal"));
      pendingPaymentApproved = false;
      showToast("Upload cancelled. No upload was counted.");
    });
    document.getElementById("demo-payment").addEventListener("click", () => {
      data.paymentRecords.push({ amount: 0.99, currency: "CAD", date: new Date().toISOString(), status: "approved-demo" });
      saveData();
      pendingPaymentApproved = true;
      closeModal(document.getElementById("payment-modal"));
      showToast("Demo payment approved.");
      processSource();
    });

    document.getElementById("delete-event").addEventListener("click", () => {
      const id = document.getElementById("edit-event-id").value;
      data.events = data.events.filter(event => event.id !== id);
      saveData();
      closeModal(document.getElementById("event-modal"));
      renderAll();
      showToast("Deadline deleted.");
    });
    document.getElementById("save-event").addEventListener("click", saveEventModal);
  }

  function openEventModal(eventId) {
    const event = data.events.find(item => item.id === eventId);
    if (!event) return;
    document.getElementById("edit-event-id").value = event.id;
    document.getElementById("edit-course").value = event.course;
    document.getElementById("edit-title").value = event.title;
    document.getElementById("edit-date").value = event.date;
    document.getElementById("edit-time").value = event.time || "";
    document.getElementById("edit-end-time").value = event.endTime || "";
    document.getElementById("edit-timezone").value = event.timeZone || "";
    document.getElementById("edit-category").value = event.category || "other";
    document.getElementById("event-modal").hidden = false;
  }

  function saveEventModal() {
    const id = document.getElementById("edit-event-id").value;
    const event = data.events.find(item => item.id === id);
    if (!event) return;
    const course = document.getElementById("edit-course").value.trim();
    const title = document.getElementById("edit-title").value.trim();
    const date = document.getElementById("edit-date").value;
    const timeZone = document.getElementById("edit-timezone").value.trim();
    if (!course || !title || !date) {
      showToast("Course, title, and date are required.");
      return;
    }
    if (timeZone && !isValidTimeZone(timeZone)) {
      showToast("Enter a valid IANA time zone or leave it blank.");
      document.getElementById("edit-timezone").focus();
      return;
    }
    event.course = course;
    event.title = title;
    event.date = date;
    event.time = document.getElementById("edit-time").value;
    event.endTime = document.getElementById("edit-end-time").value;
    event.timeZone = timeZone;
    event.category = document.getElementById("edit-category").value;
    if (!data.courses.includes(course)) data.courses.push(course);
    saveData();
    closeModal(document.getElementById("event-modal"));
    renderAll();
    showToast("Deadline updated.");
  }

  function renderStats() {
    const syllabi = document.getElementById("stat-syllabi");
    if (!syllabi) return;
    syllabi.textContent = data.syllabiProcessed;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const upcoming = data.events.filter(event => new Date(`${event.date}T00:00:00`) >= today).length;
    document.getElementById("stat-deadlines").textContent = upcoming;
    document.getElementById("stat-courses").textContent = data.courses.length;
    document.getElementById("stat-free").textContent = Math.max(0, FREE_UPLOADS - data.syllabiProcessed);
  }

  function renderUpcoming() {
    const list = document.getElementById("upcoming-list");
    if (!list) return;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const events = data.events
      .filter(event => new Date(`${event.date}T00:00:00`) >= today)
      .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))
      .slice(0, 5);
    if (!events.length) {
      list.innerHTML = '<p class="empty-state">No deadlines yet. Upload a syllabus to get started.</p>';
      return;
    }
    list.innerHTML = events.map(event => {
      const date = new Date(`${event.date}T00:00:00`);
      return `<button type="button" class="upcoming-item" data-open-event="${event.id}" style="width:100%;border:0;border-bottom:1px solid #edf2f6;background:none;text-align:left;cursor:pointer">
        <span class="upcoming-date"><strong>${date.getDate()}</strong><small>${date.toLocaleString("en", { month:"short" }).toUpperCase()}</small></span>
        <span><h3>${escapeHTML(event.title)}</h3><p>${escapeHTML(event.course)}${event.time ? ` · ${escapeHTML(formatTime(event.time))}${event.endTime ? `–${escapeHTML(formatTime(event.endTime))}` : ""}` : ""}</p></span>
        <span class="category-dot"></span>
      </button>`;
    }).join("");
    list.querySelectorAll("[data-open-event]").forEach(button => button.addEventListener("click", () => openEventModal(button.dataset.openEvent)));
  }

  function formatTime(time) {
    if (!time) return "";
    const [hour, minute] = time.split(":").map(Number);
    const period = hour >= 12 ? "PM" : "AM";
    const display = hour % 12 || 12;
    return `${display}:${String(minute).padStart(2, "0")} ${period}`;
  }

  function calendarEventLabel(event) {
    const time = event.time
      ? formatTime(event.time) + (event.endTime ? `–${formatTime(event.endTime)}` : "") + " "
      : "";
    return `${time}${event.title}`;
  }

  function initCalendar() {
    document.getElementById("prev-month").addEventListener("click", () => {
      calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() - 1, 1);
      renderCalendar();
    });
    document.getElementById("next-month").addEventListener("click", () => {
      calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() + 1, 1);
      renderCalendar();
    });
    document.getElementById("today-month").addEventListener("click", () => {
      calendarDate = new Date();
      renderCalendar();
    });
    document.querySelectorAll(".calendar-filters input[value]").forEach(input => {
      input.addEventListener("change", renderCalendar);
    });
    document.getElementById("export-events").addEventListener("click", () => exportICS(data.events, "Study-Sync-All"));
    document.getElementById("export-selected").addEventListener("click", () => {
      const selected = getSelectedEvents(data.events);
      if (!selected.length) {
        showToast("Select events with the checkboxes before exporting.");
        return;
      }
      exportICS(selected, "Study-Sync-Selected");
    });
  }

  function renderCourseFilters() {
    const container = document.getElementById("course-filters");
    if (!container) return;
    if (!data.courses.length) {
      container.innerHTML = '<p style="font-size:11px;color:#668096">No courses yet</p>';
      return;
    }
    container.innerHTML = data.courses.map(course => `
      <label><input type="checkbox" class="course-filter" value="${escapeHTML(course)}" checked> ${escapeHTML(course)}</label>
    `).join("");
    container.querySelectorAll(".course-filter").forEach(input => input.addEventListener("change", renderCalendar));
  }

  function getEnabledCourses() {
    const inputs = [...document.querySelectorAll(".course-filter")];
    if (!inputs.length) return null;
    return new Set(inputs.filter(input => input.checked).map(input => input.value));
  }

  function getEnabledCategories() {
    return new Set([...document.querySelectorAll(".calendar-filters input[value]")]
      .filter(input => input.checked)
      .map(input => input.value));
  }

  function renderCalendar() {
    const monthGrid = document.getElementById("month-grid");
    if (!monthGrid) return;
    const year = calendarDate.getFullYear();
    const month = calendarDate.getMonth();
    document.getElementById("month-label").textContent = calendarDate.toLocaleString("en", { month:"long", year:"numeric" });
    const first = new Date(year, month, 1);
    const mondayOffset = (first.getDay() + 6) % 7;
    const gridStart = new Date(year, month, 1 - mondayOffset);
    const enabledCourses = getEnabledCourses();
    const enabledCategories = getEnabledCategories();
    let html = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(day => `<div class="weekday">${day}</div>`).join("");

    for (let i = 0; i < 42; i++) {
      const date = new Date(gridStart);
      date.setDate(gridStart.getDate() + i);
      const iso = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
      const outside = date.getMonth() !== month;
      const isToday = iso === new Date().toISOString().slice(0, 10);
      const dayEvents = data.events.filter(event =>
        event.date === iso &&
        (!enabledCourses || enabledCourses.has(event.course)) &&
        enabledCategories.has(event.category || "other")
      );
      html += `<div class="calendar-day ${outside ? "outside" : ""} ${isToday ? "today" : ""}" role="gridcell">
        <div class="day-number">${date.getDate()}</div>
        ${dayEvents.map(event => `<div class="calendar-event-item">
          <button type="button" class="calendar-event ${event.category || "other"}" data-open-event="${escapeHTML(event.id)}" title="Edit ${escapeHTML(event.title)}">${escapeHTML(calendarEventLabel(event))}</button>
          <label class="calendar-event-select-label"><input type="checkbox" class="calendar-event-select" data-select-event="${escapeHTML(event.id)}" aria-label="Select ${escapeHTML(event.title)} for export" ${event.selectedForExport ? "checked" : ""}><span aria-hidden="true"></span></label>
        </div>`).join("")}
      </div>`;
    }
    monthGrid.innerHTML = html;
    monthGrid.querySelectorAll("[data-open-event]").forEach(button => {
      button.addEventListener("click", () => openEventModal(button.dataset.openEvent));
    });
    monthGrid.querySelectorAll("[data-select-event]").forEach(input => {
      input.addEventListener("change", () => {
        const event = data.events.find(item => item.id === input.dataset.selectEvent);
        if (!event) return;
        event.selectedForExport = input.checked;
        saveData();
      });
    });
  }

  function pad2(value) { return String(value).padStart(2, "0"); }
  function toICSDate(date, time) {
    if (time) {
      const [hour, minute] = time.split(":").map(Number);
      return date.replace(/-/g, "") + "T" + pad2(hour) + pad2(minute) + "00";
    }
    return date.replace(/-/g, "");
  }
  function getSelectedEvents(events) {
    return events.filter(event => event.selectedForExport);
  }

  function isValidTimeZone(timeZone) {
    try {
      new Intl.DateTimeFormat("en", { timeZone });
      return true;
    } catch (_) {
      return false;
    }
  }

  function timeZoneOffsetMinutes(timestamp, timeZone) {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    }).formatToParts(new Date(timestamp));
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    const localAsUTC = Date.UTC(
      Number(values.year), Number(values.month) - 1, Number(values.day),
      Number(values.hour), Number(values.minute), Number(values.second)
    );
    return Math.round((localAsUTC - timestamp) / 60000);
  }

  function formatUtcOffset(minutes) {
    const sign = minutes < 0 ? "-" : "+";
    const absolute = Math.abs(minutes);
    return `${sign}${pad2(Math.floor(absolute / 60))}${pad2(absolute % 60)}`;
  }

  function timezoneDefinition(timeZone, events) {
    const years = [...new Set(events
      .filter(event => event.time && event.date)
      .map(event => Number(event.date.slice(0, 4)))
      .filter(Number.isInteger))];
    if (!years.length) return [];
    const transitions = new Map();
    years.forEach(year => {
      const start = Date.UTC(year - 1, 0, 1);
      const end = Date.UTC(year + 2, 0, 1);
      const interval = 6 * 60 * 60 * 1000;
      let previous = start;
      let previousOffset = timeZoneOffsetMinutes(previous, timeZone);
      for (let cursor = previous + interval; cursor <= end; cursor += interval) {
        const offset = timeZoneOffsetMinutes(cursor, timeZone);
        if (offset !== previousOffset) {
          let low = previous;
          let high = cursor;
          while (high - low > 60000) {
            const middle = Math.floor((low + high) / 2 / 60000) * 60000;
            if (timeZoneOffsetMinutes(middle, timeZone) === previousOffset) low = middle;
            else high = middle;
          }
          const transitionAt = high;
          const offsetTo = timeZoneOffsetMinutes(transitionAt, timeZone);
          transitions.set(transitionAt, { transitionAt, offsetFrom: previousOffset, offsetTo });
        }
        previous = cursor;
        previousOffset = offset;
      }
    });
    const lines = ["BEGIN:VTIMEZONE", `TZID:${timeZone}`, `X-LIC-LOCATION:${timeZone}`];
    for (const transition of [...transitions.values()].sort((a, b) => a.transitionAt - b.transitionAt)) {
      const kind = transition.offsetTo > transition.offsetFrom ? "DAYLIGHT" : "STANDARD";
      const localStart = new Date(transition.transitionAt + transition.offsetFrom * 60000);
      const nameParts = new Intl.DateTimeFormat("en", {
        timeZone,
        timeZoneName: "short"
      }).formatToParts(new Date(transition.transitionAt));
      const zoneName = nameParts.find(part => part.type === "timeZoneName")?.value || timeZone;
      lines.push(
        `BEGIN:${kind}`,
        `TZOFFSETFROM:${formatUtcOffset(transition.offsetFrom)}`,
        `TZOFFSETTO:${formatUtcOffset(transition.offsetTo)}`,
        `TZNAME:${escapeICS(zoneName)}`,
        `DTSTART:${localStart.getUTCFullYear()}${pad2(localStart.getUTCMonth() + 1)}${pad2(localStart.getUTCDate())}T${pad2(localStart.getUTCHours())}${pad2(localStart.getUTCMinutes())}${pad2(localStart.getUTCSeconds())}`,
        `END:${kind}`
      );
    }
    if (!transitions.size) {
      const offset = timeZoneOffsetMinutes(Date.UTC(2020, 0, 1), timeZone);
      lines.push(
        "BEGIN:STANDARD",
        `TZOFFSETFROM:${formatUtcOffset(offset)}`,
        `TZOFFSETTO:${formatUtcOffset(offset)}`,
        `DTSTART:19700101T000000`,
        "END:STANDARD"
      );
    }
    lines.push("END:VTIMEZONE");
    return lines;
  }

  function escapeICS(value) {
    return String(value || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
  }
  function foldICSLines(line) {
    const parts = [];
    let remaining = line;
    while (remaining.length > 75) {
      parts.push(remaining.slice(0, 75));
      remaining = remaining.slice(75);
    }
    parts.push(remaining);
    return parts.join("\r\n ");
  }
  function buildICSContent(events) {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    let lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Study Sync//Academic Calendar//EN","CALSCALE:GREGORIAN","METHOD:PUBLISH"];
    const timeZones = [...new Set(events.filter(event => event.time && event.timeZone).map(event => event.timeZone))];
    timeZones.forEach(timeZone => {
      lines.push(...timezoneDefinition(timeZone, events.filter(event => event.timeZone === timeZone)));
    });
    events.forEach(event => {
      const uidValue = `${event.id}@studysync.local`;
      lines.push("BEGIN:VEVENT");
      lines.push(`UID:${escapeICS(uidValue)}`);
      lines.push(`DTSTAMP:${stamp}`);
      if (event.time) {
        const datePrefix = event.timeZone ? `;TZID=${event.timeZone}` : "";
        lines.push(`DTSTART${datePrefix}:${toICSDate(event.date, event.time)}`);
        if (event.endTime) lines.push(`DTEND${datePrefix}:${toICSDate(event.date, event.endTime)}`);
      } else {
        lines.push(`DTSTART;VALUE=DATE:${toICSDate(event.date, "")}`);
        const date = new Date(`${event.date}T00:00:00`);
        date.setDate(date.getDate() + 1);
        const end = `${date.getFullYear()}${pad2(date.getMonth()+1)}${pad2(date.getDate())}`;
        lines.push(`DTEND;VALUE=DATE:${end}`);
      }
      lines.push(`SUMMARY:${escapeICS(event.title)}`);
      lines.push(`DESCRIPTION:${escapeICS(`${event.course} — ${event.category || "deadline"}`)}`);
      lines.push("END:VEVENT");
    });
    lines.push("END:VCALENDAR");
    return lines.map(foldICSLines).join("\r\n") + "\r\n";
  }

  function exportICS(events, filename) {
    if (!events.length) {
      showToast("No deadlines are available to export.");
      return;
    }
    const content = buildICSContent(events);
    const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${filename}.ics`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast("Calendar file exported.");
  }

  function renderAll() {
    renderWorkspaceSemester();
    renderStats();
    renderUpcoming();
    renderCourseFilters();
    renderCalendar();
  }

  function init() {
    initNavigation();
    initAcademicYear();
    initUpload();
    initReviewActions();
    initModals();
    initCalendar();
    renderAll();
    if (window.location && window.location.hash === "#privacy") {
      showSection("upload");
      document.getElementById("privacy")?.scrollIntoView();
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (document.body.classList.contains("dashboard-page")) {
      init();
    }
  });

  if (typeof window !== "undefined") {
    window.StudySync = {
      buildICSContent,
      calendarEventLabel,
      exportICS,
      getSelectedEvents,
      workspaceSemesterLabel,
      identifyDeadlineChanges,
      renderReview,
      resolveReviewConflict,
      validISODate
    };
  }
})();
