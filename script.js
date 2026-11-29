(() => {
  "use strict";

  const STORAGE_KEY = "studySyncData";
  const FREE_UPLOADS = 2;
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
  let pendingPdfText = "";
  let pendingPaymentApproved = false;
  let reviewEvents = [];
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
    if (file.size > 10 * 1024 * 1024) {
      status.textContent = "File is too large. Please choose a document smaller than 10 MB.";
      status.style.color = "var(--danger)";
      return;
    }
    status.style.color = "var(--muted)";
    status.textContent = `Selected: ${file.name} — processing document...`;
    pendingSource = { kind: "file", file };
    pendingIsSample = false;
    pendingPdfText = "";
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
    pendingPdfText = "";
    document.getElementById("file-status").textContent = `Sample loaded: ${courseName}`;
    showToast("Sample syllabus loaded.");
  }

  async function processSource() {
    const courseInput = document.getElementById("course-name");
    const pasted = document.getElementById("pasted-text");
    const status = document.getElementById("file-status");
    let text = pasted.value.trim();
    let sourceType = "text";

    if (pendingSource && pendingSource.kind === "file") {
      sourceType = pendingSource.file.name.toLowerCase().endsWith(".pdf") ? "pdf" : "txt";
    }

    if (!text && (!pendingSource || pendingSource.kind !== "file")) {
      status.textContent = "Add a PDF, TXT file, or paste syllabus text before processing.";
      status.style.color = "var(--danger)";
      return;
    }

    if (!pendingIsSample && !pendingPaymentApproved && data.syllabiProcessed >= FREE_UPLOADS) {
      openPaymentModal();
      return;
    }

    status.style.color = "var(--muted)";
    status.textContent = "Processing locally...";
    const processButton = document.getElementById("process-syllabus");
    processButton.disabled = true;

    try {
      if (pendingSource && pendingSource.kind === "file") {
        if (sourceType === "pdf") {
          text = await extractPdfText(pendingSource.file);
        } else {
          text = await pendingSource.file.text();
        }
        if (!text.trim()) throw new Error("No readable text was found.");
      }

      const courseName = courseInput.value.trim() || inferCourseName(text);
      if (!courseName) {
        throw new Error("Enter a course name or include a course title in the syllabus.");
      }
      courseInput.value = courseName;
      const yearSelect = document.getElementById("academic-year");
      const selectedYear = yearSelect.value ? Number(yearSelect.value) : null;
      reviewEvents = extractDeadlines(text, courseName, selectedYear);
      renderReview();
      status.textContent = `${sourceType === "pdf" ? "PDF" : "Document"} processed locally — review the results below.`;
      showToast(reviewEvents.length ? `${reviewEvents.length} deadline(s) found.` : "No confident deadlines found. Add them manually.");
    } catch (error) {
      status.textContent = error.message || "The document could not be processed.";
      status.style.color = "var(--danger)";
      reviewEvents = [];
      renderReview();
    } finally {
      processButton.disabled = false;
    }
  }

  async function extractPdfText(file) {
    if (!window.pdfjsLib) throw new Error("PDF processing library is unavailable. Paste the text or use a TXT file.");
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const buffer = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buffer }).promise;
    let fullText = "";
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      fullText += content.items.map(item => item.str).join(" ") + "\n";
    }
    return fullText.trim();
  }

  const MONTHS = {
    jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
    may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
    sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10,
    dec: 11, december: 11
  };

  function extractDeadlines(text, courseName, selectedYear) {
    const events = [];
    const lines = text.split(/\r?\n|(?<=\.)\s+(?=[A-Z])/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
    const keywordPattern = /(assignment|midterm|final\s*exam|final examination|exam|quiz|group project|project|presentation|paper|essay|test)/i;

    lines.forEach(line => {
      if (!keywordPattern.test(line)) return;
      const dateMatch = findDate(line, selectedYear);
      if (!dateMatch) return;
      let category = "other";
      if (/midterm/i.test(line)) category = "midterm";
      else if (/final\s*(exam|examination)|final/i.test(line)) category = "final";
      else if (/quiz|test/i.test(line)) category = "quiz";
      else if (/group project|project/i.test(line) && /presentation/i.test(line)) category = "presentation";
      else if (/group project|project/i.test(line)) category = "project";
      else if (/presentation/i.test(line)) category = "presentation";
      else if (/assignment|paper|essay/i.test(line)) category = "assignment";

      const title = cleanEventTitle(line);
      if (!title) return;
      events.push({
        id: uid("review"),
        course: courseName,
        title,
        date: dateMatch.date,
        time: dateMatch.time,
        category,
        selected: true
      });
    });

    const unique = [];
    const seen = new Set();
    events.forEach(event => {
      const key = `${event.title.toLowerCase()}-${event.date}-${event.time || ""}`;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(event);
      }
    });
    return unique;
  }

  function findDate(line, selectedYear) {
    let match = line.match(/\b(January|February|March|April|May|June|July|August|September|Sept|October|November|December)\b\s+(\d{1,2})(?:st|nd|rd|th)?(?:,\s*(\d{4}))?/i);
    if (match) {
      const month = MONTHS[match[1].toLowerCase()];
      const day = Number(match[2]);
      let year = match[3] ? Number(match[3]) : (selectedYear || inferYear(month));
      const date = formatISO(year, month, day);
      if (!date) return null;
      return { date, time: findTime(line) };
    }
    match = line.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
    if (match) {
      const month = Number(match[1]) - 1;
      const day = Number(match[2]);
      let year = match[3] ? normalizeYear(match[3]) : (selectedYear || inferYear(month));
      const date = formatISO(year, month, day);
      if (!date) return null;
      return { date, time: findTime(line) };
    }
    return null;
  }

  function inferYear(month) {
    const now = new Date();
    const currentMonth = now.getMonth();
    let year = now.getFullYear();
    if (month < currentMonth - 2) year += 1;
    return year;
  }

  function normalizeYear(value) {
    let year = Number(value);
    if (year < 100) year += 2000;
    return year;
  }

  function formatISO(year, month, day) {
    if (!year || month < 0 || month > 11 || day < 1 || day > 31) return null;
    const date = new Date(year, month, day);
    if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) return null;
    return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  function findTime(line) {
    const match = line.match(/\b(\d{1,2})(:\d{2})?\s*(AM|PM)\b/i);
    if (!match) return "";
    let hour = Number(match[1]);
    const minutes = match[2] ? match[2].slice(1) : "00";
    const period = match[3].toUpperCase();
    if (period === "PM" && hour !== 12) hour += 12;
    if (period === "AM" && hour === 12) hour = 0;
    return `${String(hour).padStart(2, "0")}:${minutes}`;
  }

  function cleanEventTitle(line) {
    let title = line
      .replace(/\b(?:due|is due|scheduled|on|for)\b.*$/i, "")
      .replace(/[:\-]\s*$/, "")
      .replace(/\b(Fall|Winter|Spring|Summer)\b.*$/i, "")
      .trim();
    if (title.length > 90) title = title.slice(0, 90);
    return title || "Academic deadline";
  }

  function renderReview() {
    const empty = document.getElementById("review-empty");
    const wrap = document.getElementById("review-table-wrap");
    const body = document.getElementById("review-table-body");
    if (!body) return;
    if (!reviewEvents.length) {
      empty.hidden = false;
      wrap.hidden = true;
      empty.querySelector("h3").textContent = "No confident matches";
      empty.querySelector("p").textContent = "No deadline could be identified confidently. Try clearer text or add the deadline manually.";
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    wrap.hidden = false;
    body.innerHTML = reviewEvents.map((event, index) => `
      <tr>
        <td><input type="checkbox" class="review-select" data-index="${index}" ${event.selected ? "checked" : ""} aria-label="Select ${escapeHTML(event.title)}"></td>
        <td><input type="text" class="review-course" data-index="${index}" value="${escapeHTML(event.course)}" aria-label="Course name"></td>
        <td><input type="text" class="review-title" data-index="${index}" value="${escapeHTML(event.title)}" aria-label="Event title"></td>
        <td><input type="date" class="review-date" data-index="${index}" value="${event.date}" aria-label="Event date"></td>
        <td><input type="time" class="review-time" data-index="${index}" value="${event.time || ""}" aria-label="Event time"></td>
        <td><select class="review-category" data-index="${index}" aria-label="Event category">${categoryOptions(event.category)}</select></td>
        <td><button class="row-delete" type="button" data-delete-index="${index}" aria-label="Delete ${escapeHTML(event.title)}">×</button></td>
      </tr>`).join("");

    body.querySelectorAll(".review-select").forEach(input => input.addEventListener("change", () => {
      reviewEvents[Number(input.dataset.index)].selected = input.checked;
    }));
    body.querySelectorAll(".review-course").forEach(input => input.addEventListener("change", () => {
      reviewEvents[Number(input.dataset.index)].course = input.value.trim();
    }));
    body.querySelectorAll(".review-title").forEach(input => input.addEventListener("change", () => {
      reviewEvents[Number(input.dataset.index)].title = input.value.trim();
    }));
    body.querySelectorAll(".review-date").forEach(input => input.addEventListener("change", () => {
      reviewEvents[Number(input.dataset.index)].date = input.value;
    }));
    body.querySelectorAll(".review-time").forEach(input => input.addEventListener("change", () => {
      reviewEvents[Number(input.dataset.index)].time = input.value;
    }));
    body.querySelectorAll(".review-category").forEach(input => input.addEventListener("change", () => {
      reviewEvents[Number(input.dataset.index)].category = input.value;
    }));
    body.querySelectorAll("[data-delete-index]").forEach(button => button.addEventListener("click", () => {
      reviewEvents.splice(Number(button.dataset.deleteIndex), 1);
      renderReview();
    }));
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
        input.checked = selectAll.checked;
        reviewEvents[Number(input.dataset.index)].selected = selectAll.checked;
      });
    });
    const add = document.getElementById("add-deadline");
    if (add) add.addEventListener("click", () => {
      reviewEvents.push({
        id: uid("review"), course: document.getElementById("course-name").value.trim() || "Untitled course",
        title: "New deadline", date: new Date().toISOString().slice(0, 10), time: "", category: "assignment", selected: true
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
    const invalid = selected.find(event => !event.course.trim() || !event.title.trim() || !event.date);
    if (invalid) {
      showToast("Course, title, and date are required.");
      return;
    }
    selected.forEach(event => {
      data.events.push({
        id: uid("event"), course: event.course.trim(), title: event.title.trim(),
        date: event.date, time: event.time || "", category: event.category
      });
      if (!data.courses.includes(event.course.trim())) data.courses.push(event.course.trim());
    });

    if (!pendingIsSample) {
      data.syllabiProcessed += 1;
      data.uploadHistory.push({
        name: pendingSource && pendingSource.file ? pendingSource.file.name : "Pasted syllabus",
        course: document.getElementById("course-name").value.trim(),
        date: new Date().toISOString(),
        status: "approved"
      });
    }
    saveData();
    reviewEvents = [];
    pendingSource = null;
    pendingIsSample = false;
    pendingPaymentApproved = false;
    document.getElementById("pasted-text").value = "";
    document.getElementById("file-status").textContent = pendingIsSample ? "No file selected" : "No file selected";
    document.getElementById("review-empty").hidden = false;
    document.getElementById("review-empty").querySelector("h3").textContent = "Ready for review";
    document.getElementById("review-empty").querySelector("p").textContent = "Extracted deadlines will appear here. Nothing is added to your calendar until you approve it.";
    document.getElementById("review-table-wrap").hidden = true;
    renderAll();
    showToast(`${selected.length} deadline(s) added to your calendar.`);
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
    window.StudySync = { extractDeadlines, exportICS };
  }
})();
