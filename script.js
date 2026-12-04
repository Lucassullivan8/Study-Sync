(() => {
  "use strict";

  const STORAGE_KEY = "studySyncData";
  const FREE_UPLOADS = 2;
  const API_BASE_URL = "https://studysyncbsad281.vercel.app";
  const ACCESS_TOKEN_KEY = "studySyncAccessToken";
  const ACCESS_EXPIRY_KEY = "studySyncAccessExpiry";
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
  let calendarDate = new Date();
  let calendarMonthFilters = new Set();
  let sessionToken = "";

  function loadData() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!stored) return defaultData();
      return {
        ...defaultData(),
        ...stored,
        courses: Array.isArray(stored.courses) ? stored.courses : [],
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
      if (fileInput.files[0]) handleFile(fileInput.files[0]);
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
      if (file) handleFile(file);
    });

    document.getElementById("sample-syllabus").addEventListener("click", loadSample);
    document.getElementById("process-syllabus").addEventListener("click", processSource);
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

  async function handleFile(file) {
    const status = document.getElementById("file-status");
    const name = file.name.toLowerCase();
    if (!name.endsWith(".pdf") && !name.endsWith(".txt")) {
      status.textContent = "Unsupported file. Please choose a PDF or TXT file.";
      status.style.color = "var(--danger)";
      return;
    }
    const maxBytes = name.endsWith(".pdf") ? 3 * 1024 * 1024 : 200 * 1024;
    if (file.size > maxBytes) {
      status.textContent = name.endsWith(".pdf")
        ? "File is too large. Please choose a PDF no larger than 3 MB."
        : "File is too large. Please choose a text file no larger than 200 KB.";
      status.style.color = "var(--danger)";
      return;
    }
    status.style.color = "var(--muted)";
    status.textContent = `Selected: ${file.name} — processing document...`;
    pendingSource = { kind: "file", file };
    pendingIsSample = false;
  }

  function inferCourseName(text) {
    const firstLine = text.split(/\r?\n/).map(line => line.trim()).find(Boolean);
    if (!firstLine) return "";
    if (/financial accounting/i.test(firstLine)) return "Financial Accounting";
    if (/technology management/i.test(firstLine)) return "Technology Management";
    if (/finance/i.test(firstLine)) return "Finance";
    return firstLine.replace(/[-–—].*$/, "").trim().slice(0, 80);
  }

  function loadSample() {
    const courseSelect = Object.keys(SAMPLE_SYLLABI);
    const courseName = courseSelect[Math.floor(Math.random() * courseSelect.length)];
    document.getElementById("course-name").value = courseName;
    document.getElementById("pasted-text").value = SAMPLE_SYLLABI[courseName];
    pendingSource = { kind: "text", text: SAMPLE_SYLLABI[courseName] };
    pendingIsSample = true;
    document.getElementById("file-status").textContent = `Sample loaded: ${courseName}`;
    document.getElementById("source-type").value = "new-syllabus";
    showToast("Sample syllabus loaded.");
  }

  async function processSource() {
    const courseInput = document.getElementById("course-name");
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

    status.style.color = "var(--muted)";
    status.textContent = "Running two independent AI scans and checking discrepancies...";
    const processButton = document.getElementById("process-syllabus");
    processButton.disabled = true;

    try {
      let pdfText = "";
      if (file) {
        if (file.name.toLowerCase().endsWith(".pdf")) {
          if (file.size > 3 * 1024 * 1024) throw new Error("PDF files must be 3 MB or smaller.");
          const metadata = await extractPdfMetadata(file);
          pdfText = metadata.text;
          source = {
            kind: "pdf",
            base64: await fileToBase64(file),
            pageCount: metadata.pageCount
          };
        } else {
          if (file.size > 200 * 1024) throw new Error("Text files must be 200 KB or smaller.");
          text = await file.text();
          source = { kind: "text", text };
        }
      }

      if (pendingIsSample && pendingSource) source = { kind: "text", text: pendingSource.text };
      const courseName = courseInput.value.trim() || inferCourseName(text || pdfText);
      if (!courseName) {
        throw new Error("Enter a course name or include a course title in the syllabus.");
      }
      courseInput.value = courseName;
      const yearSelect = document.getElementById("academic-year");
      const selectedYear = yearSelect.value ? Number(yearSelect.value) : null;
      const response = await fetch(`${API_BASE_URL}/api/scan`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getSessionToken()}`
        },
        body: JSON.stringify({ source, courseName, selectedYear, sourceType })
      });
      const result = await response.json().catch(() => ({}));
      if (response.status === 401) {
        clearAccess();
        openAccessModal();
        throw new Error("Your demo session expired. Sign in again to scan.");
      }
      if (!response.ok) throw new Error(result.error || "The syllabus could not be scanned.");

      reviewEvents = (result.deadlines || []).map(event => ({
        ...event,
        course: courseName,
        selected: Boolean(event.selected),
        citations: Array.isArray(event.citations) ? event.citations : []
      }));
      applyExistingDeadlineChanges(reviewEvents, courseName, sourceType);
      renderScanNotices(result.missing || []);
      renderReview();
      status.textContent = "AI scan complete — review evidence and changes before approving.";
      showToast(reviewEvents.length ? `${reviewEvents.length} deadline(s) ready for review.` : "No dated deadlines found. See the scan notes.");
    } catch (error) {
      status.textContent = error.message || "The document could not be processed.";
      status.style.color = "var(--danger)";
      reviewEvents = [];
      renderScanNotices([]);
      renderReview();
    } finally {
      processButton.disabled = false;
    }
  }

  async function extractPdfMetadata(file) {
    if (!window.pdfjsLib) return { pageCount: null, text: "" };
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const buffer = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buffer }).promise;
    let fullText = "";
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      fullText += content.items.map(item => item.str).join(" ") + "\n";
    }
    return { pageCount: pdf.numPages, text: fullText.trim() };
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

  function renderReview() {
    const empty = document.getElementById("review-empty");
    const wrap = document.getElementById("review-table-wrap");
    const body = document.getElementById("review-table-body");
    if (!body) return;
    if (!reviewEvents.length) {
      empty.hidden = false;
      wrap.hidden = true;
      empty.querySelector("h3").textContent = "No dated deadlines found";
      empty.querySelector("p").textContent = "Review the scan notes for deadlines without dates. No dates were added automatically.";
      return;
    }
    empty.hidden = true;
    wrap.hidden = false;
    body.innerHTML = reviewEvents.map((event, index) => {
      const status = event.duplicateOf ? "duplicate" : event.status || "tentative";
      const citations = event.citations || [];
      const evidence = event.options
        ? `<select class="review-conflict-choice" data-index="${index}" aria-label="Choose a date to resolve the conflict"><option value="">Choose a date to resolve</option>${event.options.map((option, optionIndex) => `<option value="${optionIndex}">${escapeHTML(option.date)}${option.time ? ` ${escapeHTML(option.time)}` : ""}</option>`).join("")}</select>${event.options.map(option => (option.citations || []).map(citation => `<blockquote>${escapeHTML(citation.quote)}${citation.page ? ` <strong>· p. ${citation.page}</strong>` : ""}</blockquote>`).join("")).join("")}`
        : citations.length
          ? `<details><summary>${citations.length} source quote${citations.length === 1 ? "" : "s"}</summary>${citations.map(citation => `<blockquote>“${escapeHTML(citation.quote)}”${citation.page ? ` <strong>· p. ${citation.page}</strong>` : ""}</blockquote>`).join("")}</details>`
          : "No source quotation could be verified.";
      const changeNote = event.changeFrom
        ? `<span class="change-note">Updates ${escapeHTML(event.previousDate)} → ${escapeHTML(event.date)}</span>`
        : event.duplicateOf
          ? '<span class="change-note">Already in calendar</span>'
          : "";
      return `<tr>
        <td><input type="checkbox" class="review-select" data-index="${index}" ${event.selected ? "checked" : ""} aria-label="Select ${escapeHTML(event.title)}"></td>
        <td><input type="text" class="review-course" data-index="${index}" value="${escapeHTML(event.course)}" aria-label="Course name"></td>
        <td><input type="text" class="review-title" data-index="${index}" value="${escapeHTML(event.title)}" aria-label="Event title"></td>
        <td><input type="date" class="review-date" data-index="${index}" value="${escapeHTML(event.date || "")}" aria-label="Event date"></td>
        <td><input type="time" class="review-time" data-index="${index}" value="${escapeHTML(event.time || "")}" aria-label="Event time"></td>
        <td><select class="review-category" data-index="${index}" aria-label="Event category">${categoryOptions(event.category)}</select></td>
        <td><span class="review-status ${escapeHTML(status)}">${escapeHTML(status)}</span>${changeNote}</td>
        <td class="evidence-cell">${evidence}</td>
        <td><button class="row-delete" type="button" data-delete-index="${index}" aria-label="Remove ${escapeHTML(event.title)}">×</button></td>
      </tr>`;
    }).join("");

    body.querySelectorAll(".review-select").forEach(input => input.addEventListener("change", () => {
      reviewEvents[Number(input.dataset.index)].selected = input.checked;
    }));
    body.querySelectorAll(".review-course").forEach(input => input.addEventListener("change", () => {
      const event = reviewEvents[Number(input.dataset.index)];
      event.course = input.value.trim();
      refreshReviewMatch(event);
      renderReview();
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
    body.querySelectorAll(".review-category").forEach(input => input.addEventListener("change", () => {
      reviewEvents[Number(input.dataset.index)].category = input.value;
    }));
    body.querySelectorAll(".review-conflict-choice").forEach(input => input.addEventListener("change", () => {
      if (input.value === "") return;
      const event = reviewEvents[Number(input.dataset.index)];
      const option = event.options[Number(input.value)];
      if (!option) return;
      event.date = option.date;
      event.time = option.time || "";
      event.citations = option.citations || [];
      delete event.options;
      event.status = "tentative";
      event.manuallyResolved = true;
      event.selected = true;
      refreshReviewMatch(event);
      renderReview();
    }));
    body.querySelectorAll("[data-delete-index]").forEach(button => button.addEventListener("click", () => {
      reviewEvents.splice(Number(button.dataset.deleteIndex), 1);
      renderReview();
    }));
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
        id: uid("review"), course: document.getElementById("course-name").value.trim() || "Untitled course",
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
    const invalid = selected.find(event =>
      !event.course.trim() || !event.title.trim() || !validISODate(event.date)
    );
    if (invalid) {
      showToast("Course, title, and a valid date are required.");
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
        date: event.date, time: event.time || "", category: event.category,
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
      course: document.getElementById("course-name").value.trim(),
      sourceType,
      date: new Date().toISOString(),
      status: "approved"
    });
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
    document.getElementById("review-empty").querySelector("h3").textContent = "Ready for review";
    document.getElementById("review-empty").querySelector("p").textContent = "Extracted deadlines will appear here. Nothing is added to your calendar until you approve it.";
    document.getElementById("review-table-wrap").hidden = true;
    renderAll();
    showToast(`${selected.length} deadline(s) approved for your calendar.`);
  }

  function openPaymentModal() {
    document.getElementById("payment-modal").hidden = false;
  }

  function closeModal(modal) {
    modal.hidden = true;
  }

  function getSessionToken() {
    if (sessionToken) return sessionToken;
    try {
      return sessionStorage.getItem(ACCESS_TOKEN_KEY) || "";
    } catch {
      return "";
    }
  }

  function clearAccess() {
    sessionToken = "";
    try {
      sessionStorage.removeItem(ACCESS_TOKEN_KEY);
      sessionStorage.removeItem(ACCESS_EXPIRY_KEY);
    } catch {
      // The in-memory token is still cleared when browser storage is unavailable.
    }
    document.querySelectorAll(".dashboard-header, .dashboard-shell").forEach(element => {
      element.hidden = true;
    });
  }

  function openAccessModal() {
    const modal = document.getElementById("access-modal");
    if (modal) modal.hidden = false;
  }

  function initAccess() {
    const form = document.getElementById("access-form");
    let expiry = 0;
    let savedToken = "";
    try {
      expiry = Number(sessionStorage.getItem(ACCESS_EXPIRY_KEY) || 0);
      savedToken = sessionStorage.getItem(ACCESS_TOKEN_KEY) || "";
    } catch {
      clearAccess();
    }
    const authorized = savedToken && expiry > Date.now();
    document.querySelectorAll(".dashboard-header, .dashboard-shell").forEach(element => {
      element.hidden = !authorized;
    });
    if (authorized) {
      sessionToken = savedToken;
      return;
    }
    clearAccess();
    openAccessModal();
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const password = document.getElementById("access-password").value;
      const error = document.getElementById("access-error");
      const submit = document.getElementById("access-submit");
      error.textContent = "";
      submit.disabled = true;
      try {
        const response = await fetch(`${API_BASE_URL}/api/auth`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Sign-in failed.");
        sessionToken = result.token;
        const expiresAt = Date.now() + result.expiresIn * 1000;
        sessionStorage.setItem(ACCESS_TOKEN_KEY, sessionToken);
        sessionStorage.setItem(ACCESS_EXPIRY_KEY, String(expiresAt));
        document.querySelectorAll(".dashboard-header, .dashboard-shell").forEach(element => {
          element.hidden = false;
        });
        closeModal(document.getElementById("access-modal"));
        document.getElementById("access-password").value = "";
      } catch (requestError) {
        error.textContent = requestError.message || "Sign-in service is unavailable.";
      } finally {
        submit.disabled = false;
      }
    });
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
    if (!course || !title || !date) {
      showToast("Course, title, and date are required.");
      return;
    }
    event.course = course;
    event.title = title;
    event.date = date;
    event.time = document.getElementById("edit-time").value;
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
        <span><h3>${escapeHTML(event.title)}</h3><p>${escapeHTML(event.course)}${event.time ? ` · ${escapeHTML(formatTime(event.time))}` : ""}</p></span>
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
      const selected = data.events.filter(event => event.selectedForExport);
      if (!selected.length) {
        showToast("Click calendar events to select them before exporting.");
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
        ${dayEvents.map(event => `<button type="button" class="calendar-event ${event.category || "other"}" data-open-event="${event.id}" title="${escapeHTML(event.title)}">${escapeHTML(event.time ? formatTime(event.time) + " " : "")}${escapeHTML(event.title)}</button>`).join("")}
      </div>`;
    }
    monthGrid.innerHTML = html;
    monthGrid.querySelectorAll("[data-open-event]").forEach(button => {
      button.addEventListener("click", () => openEventModal(button.dataset.openEvent));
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
  function exportICS(events, filename) {
    if (!events.length) {
      showToast("No deadlines are available to export.");
      return;
    }
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    let lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Study Sync//Academic Calendar//EN","CALSCALE:GREGORIAN","METHOD:PUBLISH"];
    events.forEach(event => {
      const uidValue = `${event.id}@studysync.local`;
      lines.push("BEGIN:VEVENT");
      lines.push(`UID:${escapeICS(uidValue)}`);
      lines.push(`DTSTAMP:${stamp}`);
      if (event.time) {
        lines.push(`DTSTART:${toICSDate(event.date, event.time)}`);
        const start = new Date(`${event.date}T${event.time}:00`);
        const end = new Date(start.getTime() + 60 * 60 * 1000);
        const endDate = `${end.getFullYear()}-${pad2(end.getMonth() + 1)}-${pad2(end.getDate())}`;
        const endTime = `${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
        lines.push(`DTEND:${toICSDate(endDate, endTime)}`);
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
    const content = lines.map(foldICSLines).join("\r\n") + "\r\n";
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
    renderStats();
    renderUpcoming();
    renderCourseFilters();
    renderCalendar();
  }

  function init() {
    initAccess();
    initNavigation();
    initAcademicYear();
    initUpload();
    initReviewActions();
    initModals();
    initCalendar();
    renderAll();
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (document.body.classList.contains("dashboard-page")) {
      init();
    }
  });

  if (typeof window !== "undefined") {
    window.StudySync = {
      exportICS,
      identifyDeadlineChanges,
      validISODate
    };
  }
})();
