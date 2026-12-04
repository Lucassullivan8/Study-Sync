# Study Sync

Study Sync turns course syllabi and instructor announcements into reviewable academic calendar events. The static website remains compatible with GitHub Pages; its private Gemini API runs as Vercel serverless functions.

## Features

- Responsive homepage, student dashboard, and existing Study Sync branding
- Two independent Google Gemini PDF/text scans, with a third source recheck for discrepancies
- Date validation, quoted evidence, PDF page references, and verified/tentative/conflicting review states
- Manual approval for deadline imports and instructor-announcement calendar updates
- Duplicate prevention, monthly calendar, filters, and `.ics` export
- First two syllabi free, then a clearly labeled $0.99 CAD demo payment flow per syllabus
- Browser-local calendar data and source quotations; uploaded files are sent to Google Gemini for AI processing but are not stored by Study Sync
- Open access and best-effort in-memory scan rate limits

## Publish the website on GitHub Pages

1. Push `index.html`, `dashboard.html`, `style.css`, `script.js`, and `README.md` to the repository's default branch.
2. Open **Settings > Pages** on GitHub.
3. Under **Build and deployment**, choose **Deploy from a branch**, select the default branch and `/ (root)`, then save.
4. The GitHub Pages site can continue using its existing URL. The dashboard calls the Vercel API at `https://studysyncbsad281.vercel.app`.

## Deploy the API on Vercel

Import this repository into Vercel with the repository root as the project root. Add the following **server-side environment variables** in **Project Settings > Environment Variables**, then redeploy:

| Variable | Required value |
| --- | --- |
| `GEMINI_API_KEY` | The Gemini API key. Keep it only in Vercel; never add it to the static files. |
| `ALLOWED_ORIGINS` | Optional comma-separated exact origins. Defaults to `https://lucassullivan8.github.io,https://studysyncbsad281.vercel.app`. Include any custom GitHub Pages or Vercel domain that hosts the site. Do not include URL paths or trailing slashes. |

Only `GEMINI_API_KEY` is required. The dashboard and scan endpoint are open to visitors from the allowed website origins; no account or password is needed. The Gemini API key remains exclusively on Vercel and is sent only from the server to Google.

Basic rate limits are held in server memory: five scans per IP per hour and 30 scans per function instance per hour. Serverless instances may not share memory and can restart, so these limits are best-effort abuse protection, not a global quota. A scan uses two Gemini requests and one additional request when rechecking discrepancies.

Use the Gemini API key configured in Vercel as `GEMINI_API_KEY`. The scanner uses the exact stable model ID `gemini-3.5-flash-lite` with the Gemini API `v1beta` ListModels and `generateContent` endpoints. Before scanning, it checks Google's ListModels response with your configured key and confirms that this model supports `generateContent`; the check is cached briefly per server instance. Google's model documentation lists PDF input support and free-tier token pricing for [Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite). Account eligibility, free-tier quotas, and availability can still vary.

The API has a 3 MB PDF limit and a 200 KB text limit to stay below Vercel's request-body cap. The API key is never included in the browser code. Uploaded files are processed in memory for the request and are not saved to local or remote storage by Study Sync. Approved events and their source quotations are saved in the current browser's localStorage. Gemini requests are subject to Google's service and data terms; students should verify AI-generated deadlines against their original syllabus.

## Test

Run the dependency-free scanner and calendar-change tests with:

```sh
node --test test/scanner.test.js
```

## Demo flow and pricing

1. Open `dashboard.html` to use the dashboard immediately.
2. Use **Load sample syllabus** or upload a PDF/TXT file, then choose **Process syllabus**.
3. Review each deadline's status and source quotation/page. Conflicts require a manual date choice; tentative dates are not preselected.
4. For an updated syllabus or instructor announcement, review the proposed date replacement and approve it to replace the old calendar event.
5. Approve selected events to add them to the calendar, then export `.ics` as before.
6. The first two approved syllabus uploads are free. Further syllabus uploads show the existing $0.99 CAD simulated payment. Instructor announcements do not count as additional syllabi; no actual payment is collected.

Sample syllabi do not count toward the free-upload allowance. Calendar events, upload counts, and demo payment records stay in the current browser's localStorage and are not synchronized between devices.
