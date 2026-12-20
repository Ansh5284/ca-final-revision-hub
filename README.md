# CA Final Revision Hub

A chapter-wise revision portal for **CA Final** students covering **Financial Reporting (FR)**, **Advanced Audit**, **Indirect Taxes (IDT)**, **Advanced Financial Management (AFM)**, and **Direct Taxes (DT)** — built with React, TypeScript, Tailwind CSS, Google Drive API, and Firebase.

> **Status:** Beta — Currently focused primarily on **FR, Audit, and IDT**, with **AFM** and **DT** content expanding progressively.

---

## Key Features

### 1. Chapter-Wise Revision Library
- **Automatic Drive Organization:** Reads public read-only Google Drive subject folders and groups **Modules & Notes, Slide Decks, Infographics, Audio Overviews, Video Overviews, Practice Q&A, and ICAI Suggested Answers** neatly inside their respective chapter sections.
- **Subject-Exclusive Smart Search:** Press `/` to search strictly within the currently selected subject by chapter, Ind AS / SA / section number, or filename — automatically surfacing sibling revision materials for the matched chapter.
- **Pre-Landing Welcome & Disclaimer:** Greets first-time visitors with an overview of current beta coverage, upcoming features, and a clear quick-revision disclaimer before entering the hub.

### 2. Multi-Window View-Only Reader & Media Player
- **Multi-Window Workspace:** Open multiple slides, PDFs, infographics, audio, or video files simultaneously. Drag, resize, minimize to dock, tile side-by-side, or switch to fullscreen.
- **Pop-Out New Tab Flow:** Open any file in a dedicated standalone tab (automatically closing the floating window in the main hub) and return cleanly to the original hub tab.
- **Chapter & Companion Switcher:** Jump between companion files or switch chapters directly inside the viewer.
- **Audio Speed Controls:** Listen to chapter audio overviews at **1×, 1.25×, 1.5×, 1.75×, and 2×** playback speeds.

### 3. Weekly Pop Quiz Engine (Firebase-Backed)
- **Three Practice Modes:**
  - **Date-Wise Calendar:** Pick any weekly quiz date from an interactive calendar widget and revisit past attempts & scores.
  - **Chapter / Standard Focus:** Filter questions by specific Ind AS, SA, or chapter across uploaded quizzes.
  - **Cross-Date Random Mix:** Generate randomized revision quizzes sampled across multiple dates while keeping integrated case-study scenarios intact.
- **Exam-Style Runner UX:**
  - **Countdown Timer:** Defaults to **1 minute per question**, with presets (`1m/Q`, `1.5m/Q`, `Off`), custom duration (`1–240 min`), pause/reset controls, a smooth depleting progress bar, and time-taken tracking upon submission.
  - **Pinned Question Navigator:** Quickly jump between questions and track answered/unanswered progress.
  - **Collapsible Case Studies & Questions:** Minimize long case scenarios or individual question cards to stay focused.
- **Question Review & Admin Curated Remarks:** Students can flag potential errors or exceptions on AI-assisted questions. Verified admins can accept, modify, or author a single official errata/clarification remark displayed to all students on that question.
- **Private Cloud Progress:** Signed-in users (Google Sign-In via Firebase Auth) save in-progress drafts and completed score history privately in Firestore.

### 4. Doubt Community Forum
- Post subject- and chapter-tagged doubts, browse peer discussions, and reply with explanations backed by Firebase Firestore.
- Supports thread resolution and admin-verified answers.

### 5. Descriptive Lab & Private Feedback
- **Descriptive Lab:** Dedicated section for upcoming descriptive answer practice and analysis.
- **Private Feedback Form:** Submits student feedback (bug reports, missing chapters, content suggestions) through a free **Google Apps Script** Web App into a private Google Sheet.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Motion
- **Content Source:** Google Drive REST API v3 (read-only public folders)
- **Auth & Database:** Firebase Authentication (Google Sign-In) & Cloud Firestore
- **Feedback Webhook:** Google Apps Script Web App
- **Hosting / CI:** GitHub Pages via GitHub Actions

---

## Google Drive Folder Structure

Organize each CA Final subject folder in Google Drive (`Anyone with the link can view`) so the portal automatically discovers chapters, media, and weekly quizzes:

```text
Subject Root Folder (e.g., Financial Reporting)
├── Chapter 1 - Ind AS 115 Revenue/
│   ├── Notes / Module PDFs
│   ├── Slide Decks/
│   ├── Infographics/
│   ├── Audio Overviews/         # .mp3, .m4a, .wav
│   └── Video Overviews/         # .mp4, .webm
├── Chapter 2 - Ind AS 116 Leases/
│   └── ...
├── ICAI Suggested Answers/
├── Practice Questions/
└── Quizzes/
    ├── 2026-12-10_IndAS_Quiz.json
    └── 2026-12-17_IndAS_Quiz.json
```

### Weekly Quiz JSON Format (`Subject > Quizzes/*.json`)

Save weekly quizzes as `.json` files inside a `Quizzes` folder under the relevant subject:

```json
{
  "metadata": {
    "Date": "2026-12-10",
    "Subject": "CA Final - Financial Reporting (Indian Accounting Standards - Ind AS)",
    "Quiz_Title": "CA Final FR Deep Analysis Quiz #1",
    "Total_Questions": 40,
    "Ind_AS_Focus": {
      "Ind AS 115": ["Q1", "Q2"]
    }
  },
  "questions": [
    {
      "type": "case_study",
      "case_study_id": "CS1",
      "title": "Revenue Recognition — Bundled Contract",
      "ind_as_covered": ["Ind AS 115"],
      "case_scenario": "Full integrated case study background text...",
      "sub_questions": [
        {
          "question_no": "Q1",
          "ind_as_tested": "Ind AS 115",
          "question": "Question text...",
          "options": {
            "A": "Option A",
            "B": "Option B",
            "C": "Option C",
            "D": "Option D"
          },
          "correct_answer": "B",
          "reason": "ICAI standard reasoning and calculation..."
        }
      ]
    },
    {
      "type": "standalone",
      "question_no": "Q40",
      "ind_as_tested": "Ind AS 7",
      "question": "Standalone MCQ question text...",
      "options": {
        "A": "Option A",
        "B": "Option B",
        "C": "Option C",
        "D": "Option D"
      },
      "correct_answer": "B",
      "reason": "ICAI standard reasoning..."
    }
  ]
}
```

---

## Local Development

### Prerequisites
- Node.js 20+ (22 recommended)
- npm

### Installation & Commands

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env
# Fill in your Google Drive API key, Folder IDs, and Apps Script URL in .env

# 3. Start local development server (http://localhost:3000)
npm run dev

# 4. Type-check
npm run lint

# 5. Build for production
npm run build
```

### Running Unit Tests

Core business logic (Drive normalization, subject-exclusive search, window management, quiz engine, timer, doubt validation, and question review validation) is covered by Node unit tests:

```bash
npx tsx --test src/utils/*.test.ts
```

---

## Environment Variables & GitHub Actions Secrets

Configure the following variables in `.env` for local runs and in **GitHub Repository → Settings → Secrets and variables → Actions** for GitHub Pages deployment:

| Variable / Secret | Required | Description |
| :--- | :---: | :--- |
| `VITE_GOOGLE_DRIVE_API_KEY` | Yes | Google Cloud API key restricted to **Google Drive API** and your GitHub Pages HTTP referrer (`https://<username>.github.io/*`). |
| `VITE_DRIVE_FOLDER_FR` | Optional | Public Google Drive Folder ID for Financial Reporting (overrides default in `src/config/driveConfig.ts`). |
| `VITE_DRIVE_FOLDER_AUDIT` | Optional | Public Google Drive Folder ID for Advanced Audit. |
| `VITE_DRIVE_FOLDER_AFM` | Optional | Public Google Drive Folder ID for Advanced Financial Management. |
| `VITE_DRIVE_FOLDER_IDT` | Optional | Public Google Drive Folder ID for Indirect Taxes. |
| `VITE_DRIVE_FOLDER_DT` | Optional | Public Google Drive Folder ID for Direct Taxes. |
| `VITE_DRIVE_ROOT_FOLDER_ID` | Optional | Single parent folder ID if all 5 subject folders live under one root folder. |
| `VITE_FEEDBACK_SCRIPT_URL` | Optional | Deployed Google Apps Script Web App URL ending in `/exec` for logging feedback. |
| `VITE_DESCRIPTIVE_UPLOAD_SCRIPT_URL` | Optional | Optional Google Apps Script `/exec` URL for descriptive submissions. |

---

## Firebase & Feedback Setup

### 1. Firebase Authentication & Firestore
1. Ensure `firebase-applet-config.json` points to your Firebase project and Firestore database.
2. In **Firebase Console → Authentication → Settings → Authorized domains**, add your GitHub Pages domain (e.g., `<username>.github.io`) so Google Sign-In works in production.
3. Deploy the security rules in `firestore.rules` (schemas documented in `firebase-blueprint.json`). Collections used:
   - `/doubts/{doubtId}` & `/doubts/{doubtId}/replies/{replyId}` — Public community doubts & replies
   - `/quizAttempts/{attemptId}` — Private per-user quiz drafts & completed results
   - `/quizQuestionReports/{reportId}` — Student-reported question concerns (private to reporter & admin)
   - `/quizQuestionRemarks/{questionKey}` — Admin-curated official question errata/remarks
   - `/admins/{adminUid}` — Admin role allowlist

### 2. Private Feedback Sheet (Google Apps Script)
1. Open your private Google Sheet and go to **Extensions → Apps Script**.
2. Paste the script from [`docs/google-apps-script-feedback.gs`](docs/google-apps-script-feedback.gs).
3. Click **Deploy → New deployment → Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
4. Copy the generated Web App URL (ending in `/exec`) and save it as `VITE_FEEDBACK_SCRIPT_URL`.

---

## Deployment to GitHub Pages

This repository includes an automated workflow at [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):

1. Push to the `main` branch (or trigger manually via **Actions → Workflow Dispatch**).
2. In **Repository Settings → Pages**, set **Source** to **GitHub Actions**.
3. The workflow builds the Vite static bundle (`base: './'`), adds `.nojekyll` and `404.html` SPA fallback, and publishes to GitHub Pages.

---

## Project Structure

```text
├── .github/workflows/deploy.yml       # Automated GitHub Pages build & deploy
├── docs/google-apps-script-feedback.gs # Google Apps Script webhook for private feedback sheet
├── firebase-blueprint.json            # Firestore data schemas & collection contracts
├── firestore.rules                    # Firestore security rules
├── src/
│   ├── components/                    # UI views (Library, Viewer, Pop Quiz, Timer, Doubts, Feedback, etc.)
│   ├── config/driveConfig.ts          # Subject definitions & Drive folder configuration
│   ├── data/                          # Fallback / bundled demo catalog & sample quiz data
│   ├── services/                      # Drive API, Firebase Auth/Firestore, Quiz & Feedback services
│   ├── types/                         # TypeScript domain models
│   └── utils/                         # Pure logic modules & *.test.ts unit test suites
└── vite.config.ts                     # Vite build configuration (relative base for GitHub Pages)
```

---

## Disclaimer & Credits

- **Disclaimer:** The study materials, summaries, and weekly quizzes hosted on this portal are personal revision notes prepared with the assistance of AI. They may contain errors, omissions, or outdated provisions and **must not be relied upon as a sole source of exam preparation**. Always cross-verify with official **ICAI Study Material, RTPs, MTPs, and Statutory Updates**. Use this portal strictly for quick revision.
- **Credits:** Co-developed by **Ansh Jain** and **Gemini AI**.
