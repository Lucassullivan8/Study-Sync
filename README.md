# Study Sync

Study Sync is a static, browser-based prototype for organizing university deadlines. It turns PDF, TXT, or pasted syllabus text into reviewable calendar events and exports approved deadlines as `.ics` files for Google Calendar, Apple Calendar, or Microsoft Outlook.

## Features

- Responsive homepage and student dashboard
- Local PDF text extraction with PDF.js
- TXT and pasted-text syllabus processing
- Confidence-based deadline extraction with manual review
- Editable monthly calendar with course and category filters
- Standard `.ics` calendar export
- Two-free-syllabi demo pricing model with simulated payments
- LocalStorage persistence and demo reset
- PDF, TXT, and sample-syllabus demonstration support

## Publish with GitHub Pages

1. Push `index.html`, `dashboard.html`, `style.css`, `script.js`, and `README.md` to the repository's default branch.
2. Open the repository on GitHub.
3. Select **Settings > Pages**.
4. Under **Build and deployment**, choose **Deploy from a branch**.
5. Select the default branch and the `/ (root)` folder, then choose **Save**.
6. After GitHub finishes deployment, open the published Pages URL.

All application paths are relative, so the site can also work from a repository subpath.

## Classroom demonstration

1. Open `dashboard.html`.
2. Choose **Load sample syllabus** and select **Process syllabus**.
3. Review or edit a deadline in the table.
4. Choose **Approve and Add to Calendar**.
5. Open **Calendar** to view, filter, edit, delete, and export deadlines.
6. Repeat with a second syllabus to demonstrate both free uploads.
7. Start processing a third real syllabus to display the $0.99 CAD demo payment modal.
8. Use **Continue with Demo Payment** to demonstrate the approved payment flow.
9. Use **Reset Demo** to clear all local data and restore two free uploads.

Sample syllabi do not consume free uploads. Cancelled uploads, processing failures, and pasted-text demos do not count as approved syllabus uploads.

## Technical limitations

- PDF.js is loaded from a pinned CDN; an internet connection is required for PDF extraction.
- Scanned or image-only PDFs may have no extractable text and require manual entry.
- Extraction uses conservative text patterns and does not infer dates that cannot be associated confidently with a deadline.
- Payment is a clearly labeled simulation. No payment information is collected and no real charge occurs.
- Data is stored only in browser localStorage and is not synchronized across devices or browsers.
