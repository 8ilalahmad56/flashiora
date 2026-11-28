# Project Specification & Execution Plan: Flashiora — AI Study Flashcard Generator & Quiz Engine

**Project Title:** Flashiora — AI-Powered Study Flashcard Generator & Smart Quiz Platform  
**Target Architecture:** 
* **Frontend:** Semantic HTML5, Responsive Modern CSS3, and Vanilla JavaScript (ES6+)
* **Spaced Repetition Engine:** SuperMemo (SM-2) Memory Retention Algorithm
* **Backend & API Layer:** Lightweight Node.js / Express Server
* **Database & Cloud Sync:** Supabase Cloud Database (PostgreSQL) & Supabase Realtime
* **AI Cognitive Engine:** Google Gemini Multilingual API (`gemini-1.5-flash` / `gemini-2.0-flash`)
**Budget & Cost Model:** 100% Free Tier (Google AI Studio Free API, Supabase Free Tier, Render/Vercel Free Tier)

---

## 1. Project Overview & Architecture Verification

### 1.1 Focus on HTML, CSS, and JavaScript
This project is built directly with core web technologies—**HTML5, CSS3, and Vanilla JavaScript**—without relying on heavy frameworks like React or Vue:
* **HTML5:** Semantic document structure (`<main>`, `<section>`, `<article>`, `<dialog>`), accessible forms, and clean markup.
* **CSS3:** Modern CSS styling with Flexbox, CSS Grid, custom properties (CSS variables for light/dark theme), and 3D transform animations for interactive card flipping.
* **Vanilla JavaScript (ES6+):** Modular scripts handling DOM manipulation, asynchronous network requests via the `Fetch` API, event handling, real-time message broadcasting, and local state management.

### 1.2 Integration of the SuperMemo (SM-2) Algorithm
The **SuperMemo (SM-2) algorithm** is a foundational pillar of this platform. Rather than reviewing cards randomly or relying solely on a user's subjective feeling, the system uses SM-2 to mathematically model the human forgetting curve:
* It calculates the optimal review interval for each flashcard based on past performance.
* Each card maintains an **Easiness Factor (EF)**, a **Repetition Count**, and a **Next Review Date**.
* When combined with AI semantic grading, the algorithm receives objective scoring rather than biased self-ratings.

### 1.3 Feasibility of Free APIs & Hosting
* **Google Gemini API (via Google AI Studio):** Provides a 100% free tier allowing 15 requests per minute, 1,000,000 tokens per minute, and 1,500 daily requests. It features native PDF text extraction, multilingual capabilities, and fast response times.
* **Supabase Free Tier:** Provides free cloud PostgreSQL database storage, built-in user authentication, and free Realtime Channels for multiplayer battles.
* **Free Cloud Hosting:** Static HTML/CSS/JS frontend deploys seamlessly to Vercel or GitHub Pages, while the lightweight Node.js backend runs on Render's free web service.

---

## 2. Core Functional Requirements & Feature Breakdown

### 2.1 Feature A: Dynamic PDF-to-MCQ Quiz Engine with Smart Result Card & AI Explanations
1. **Configurable Quiz Generation:**
   * The user uploads a study document (PDF or text).
   * The user chooses the **Question Quantity** (e.g., 5, 10, 15, or 20 questions) and difficulty level.
   * Gemini processes the material and creates multiple-choice questions with 4 options and the correct answer key.
2. **Interactive Quiz Experience:**
   * Clean JavaScript-driven stepper with progress indicators, countdown timers, and radio-button choices.
3. **Comprehensive Result Card:**
   * Displays total score, calculated percentage success rate (e.g., 85%), and performance badges (e.g., "Mastery Achieved" vs. "Needs Review").
   * Lists every question side-by-side with the user's selected option and the correct answer.
4. **Interactive AI "Explain Why" Button:**
   * Every question the user missed includes an **"Explain Why"** button.
   * Clicking the button triggers an on-demand AI explanation that explains:
     * Why the correct answer is factually right based on the uploaded notes.
     * Why the user's selected choice is wrong and identifies the conceptual trap.
     * A one-sentence memory rule for quick revision.

---

### 2.2 Feature B: Active Recall Flashcards with AI-Powered Semantic Answer Grading
Standard flashcard applications suffer from the **"Illusion of Competence"**: students flip a card, read the answer, think *"I knew that!"*, and hit "Easy". This produces inaccurate retention data.

This project introduces **True Active Recall with Objective AI Grading**:
1. **Front of Card with Typed Answer Field:**
   * The front of the flashcard displays the question and an interactive `<textarea>` answer box.
   * The user **must type their answer in their own words** before flipping.
2. **AI Semantic Matching (Meaning Over Exact Phrasing):**
   * The user clicks **"Check Answer & Flip"**.
   * The system compares the user's typed response with the model answer using Gemini.
   * It evaluates whether the core concepts were understood, allowing for synonyms, paraphrasing, or minor spelling errors.
3. **Visual Feedback & Direct SM-2 Scoring:**
   * The card flips with a 3D CSS animation to reveal both answers and an objective AI score:
     * **Correct (Green Badge):** Maps to high SM-2 quality (Score 4–5). Interval extended.
     * **Partially Correct (Yellow Badge):** Maps to moderate SM-2 quality (Score 3). Short interval.
     * **Incorrect (Red Badge):** Maps to low SM-2 quality (Score 0–1). Card reset for review today.
   * Provides 1–2 sentences of constructive feedback explaining what concepts were missing.

---

### 2.3 Feature C: SuperMemo (SM-2) Spaced Repetition Engine
The SM-2 algorithm manages memory retention through mathematical scheduling:
* **Easiness Factor Calculation:** Starts at a baseline of 2.5 and dynamically adjusts after each review based on the student's performance grade.
* **Interval Growth:**
  * First successful repetition: 1 day.
  * Second successful repetition: 6 days.
  * Subsequent repetitions: Previous interval multiplied by the Easiness Factor.
* **Daily Review Deck:** Automatically filters cards where the scheduled review date is less than or equal to today's date.
* **AI-Adaptive Remediation:** If a card is failed three times consecutively, the system calls Gemini to break that difficult card down into two simpler foundational cards.

---

### 2.4 Feature D: 1v1 Real-Time Quiz Battle (Room Code & Friend Invite)
Turns studying into a synchronized multiplayer challenge:
1. **Room Creation:** Host uploads a PDF or selects a deck, clicks "Create Battle", and receives a unique 6-character room code (e.g., `BTL-8942`).
2. **Joining with Code:** A friend visits the site, inputs the room code, and clicks "Join".
3. **Synchronized Battle:**
   * Both screens connect via Supabase Realtime Channels or WebSockets.
   * Both players see the identical question at the same second with a 15-second timer.
   * Live split-screen progress bars update as each user answers.
   * Faster correct answers earn higher speed bonus points.
4. **Podium & Mutual Review:** Displays the winner, final scores, and gives both students access to the AI "Explain Why" buttons for missed questions.

---

### 2.5 Feature E: Multi-Language AI PDF Explanation & Reader
Helps students understand difficult academic material in their native language:
1. **Language & Style Selection:**
   * Users can select their desired explanation language (e.g., English, Urdu, Hindi, Spanish, French, Arabic, German, etc.).
   * Users choose an explanation format:
     * **Executive Summary:** High-level overview of core takeaways.
     * **"Explain Like I’m 5" (ELI5):** Simple analogies and accessible phrasing.
     * **Exam Revision Sheet:** High-yield bullet points, formulas, definitions, and key dates.
     * **Detailed Chapter Breakdown:** In-depth conceptual explanations.
2. **Interactive Document Q&A:** A dedicated panel allowing students to ask clarifying questions about the PDF in their selected language.

---

## 3. Database Architecture & Data Design (Supabase / PostgreSQL)

The database schema is organized into structured tables to support user profiles, decks, SM-2 flashcard parameters, quizzes, and live multiplayer rooms:

| Table Name | Description | Key Fields & Attributes |
| :--- | :--- | :--- |
| **`profiles`** | User account information | `id` (UUID, Primary Key), `username` (Text), `created_at` (Timestamp) |
| **`decks`** | Subject collections or uploaded documents | `id` (UUID), `user_id` (References profiles), `title` (Text), `description` (Text), `source_file_url` (Text link to stored PDF), `created_at` |
| **`flashcards`** | Individual cards tracked by the SM-2 algorithm | `id` (UUID), `deck_id` (References decks), `question` (Text), `expected_answer` (Text), `easiness_factor` (Float, default 2.5), `interval_days` (Integer, default 0), `repetitions` (Integer, default 0), `next_review_date` (Date), `consecutive_failures` (Integer) |
| **`quizzes`** | Generated quiz instances and session scores | `id` (UUID), `deck_id` (References decks), `user_id` (References profiles), `total_questions` (Integer), `score` (Integer), `success_rate` (Float percentage), `created_at` |
| **`quiz_questions`** | Individual questions within a quiz | `id` (UUID), `quiz_id` (References quizzes), `question_text` (Text), `options` (Array of 4 strings), `correct_option_index` (Integer 0-3), `user_selected_index` (Integer), `is_correct` (Boolean), `ai_explanation` (Text cache) |
| **`battle_rooms`** | Live 1v1 multiplayer game lobbies | `id` (UUID), `room_code` (String, e.g. "BTL-8942"), `deck_id` (References decks), `quiz_payload` (JSON structure of questions), `host_user_id` (UUID), `guest_user_id` (UUID), `status` (waiting / active / completed), `host_score` (Integer), `guest_score` (Integer), `winner_user_id` (UUID) |

---

## 4. AI Prompt Strategy & Structured Output Design

All AI interactions use structured prompt engineering with the Google Gemini API to return predictable formats:

### 4.1 MCQ Generation Specifications
* **Input Parameters:** Document text extracted from PDF, requested question count (5, 10, 15, or 20), difficulty level.
* **System Instructions:** Acts as an academic examiner. Identifies core concepts and generates multiple-choice questions with 4 distinct options, exactly one correct option, and a brief memory hint.
* **Output Format:** Clean structured array of question objects containing the prompt, options array, and correct index.

### 4.2 Remedial AI Explanation Specifications (For Missed MCQs)
* **Input Parameters:** Question text, four options, correct answer, and the user's incorrect answer choice.
* **System Instructions:** Acts as a supportive tutor. Analyzes the difference between the correct concept and the misconception behind the user's choice.
* **Output Structure:** 
  1. Explanation of why the correct option is factually accurate based on the text.
  2. Explanation of why the user's selected choice is wrong and the common pitfall it represents.
  3. A concise memory mnemonic or takeaway under 100 words.

### 4.3 Semantic Flashcard Grading Specifications
* **Input Parameters:** Flashcard question, reference answer, student's typed response.
* **System Instructions:** Evaluates conceptual understanding rather than requiring identical phrasing. Tolerates minor spelling mistakes and synonyms while checking for essential concepts.
* **Evaluation Categories:**
  * **Correct:** Complete conceptual understanding $\rightarrow$ SM-2 Quality Score: 5
  * **Partially Correct:** Key point present but missing secondary details $\rightarrow$ SM-2 Quality Score: 3
  * **Incorrect:** Factually incorrect, irrelevant, or missing the core concept $\rightarrow$ SM-2 Quality Score: 1
* **Output Structure:** Classification grade, numerical accuracy percentage (0–100%), designated SM-2 quality score, and 1–2 sentences of specific feedback.

### 4.4 Multi-Language Explanation Specifications
* **Input Parameters:** Document text, requested target language (e.g., Urdu, Hindi, Spanish, French, English), selected explanation style (Summary, ELI5, Exam Revision Sheet, Detailed).
* **System Instructions:** Explains the text fluently in the requested language, retaining essential technical terms where appropriate while translating conceptual explanations naturally.

---

## 5. Master Architecture & Complete System Flowchart

```mermaid
flowchart TD
    User(["Student / User (HTML5/CSS3/JavaScript)"]) --> Upload["Upload PDF / Select Study Deck"]
    Upload --> Backend["Express API Backend / Supabase Storage"]
    Backend --> GeminiCore["Google Gemini API (100% Free Tier)"]

    %% 4 Core Action Pathways
    GeminiCore --> Path1["1. Multi-Language Explainer"]
    GeminiCore --> Path2["2. Configurable MCQ Quiz"]
    GeminiCore --> Path3["3. Active Recall Flashcards"]
    GeminiCore --> Path4["4. 1v1 Room-Code Battle"]

    %% Path 1: Multi-Language Explanation
    Path1 --> LangOpt["User Selects Language (Urdu, Hindi, Spanish, etc.) & Style"]
    LangOpt --> ExpOutput["AI Generates Deep Explanation & Interactive Q&A"]

    %% Path 2: Dynamic MCQ Quiz
    Path2 --> MCQCount["User Chooses MCQ Count (5, 10, 15, 20)"]
    MCQCount --> QuizRunner["Interactive Quiz Runner (Vanilla JS Timer & Stepper)"]
    QuizRunner --> ResultCard["Quiz Result Card (Score & Success Rate %)"]
    ResultCard --> ExplainBtn["AI 'Explain Why' Button for Missed Questions"]
    ExplainBtn --> RemedialAI["Gemini Explains Why Correct is Right & Why User Was Wrong"]

    %% Path 3: Active Recall Flashcards
    Path3 --> CardFront["Card Front: Question + Typed Answer Box"]
    CardFront --> UserTypes["User Types Answer Before Flipping"]
    UserTypes --> AISemantic["Gemini Semantic Grader (Evaluates Meaning)"]
    AISemantic --> GradeBadge["Grade: Correct (Green) / Partial (Yellow) / Incorrect (Red)"]
    GradeBadge --> SM2Engine["SM-2 Spaced Repetition Engine (Calculates Next Review Date)"]

    %% Path 4: 1v1 Room-Code Quiz Battle
    Path4 --> RoomGen["Host Generates 6-Digit Room Code (e.g. BTL-8942)"]
    RoomGen --> FriendJoin["Friend Enters Room Code to Join"]
    FriendJoin --> SyncBattle["Real-Time Live Battle (Shared 15s Timer & Speed Points)"]
    SyncBattle --> BattlePodium["Victory Podium & Head-to-Head Review"]

    %% Cloud Database
    ExpOutput --> SupaDB[("Supabase Cloud Database & Auth")]
    ResultCard --> SupaDB
    SM2Engine --> SupaDB
    BattlePodium --> SupaDB
```

---

## 6. Step-by-Step Implementation Roadmap

### Phase 1: Semantic HTML Markup & CSS Styling Foundation
* Create the core HTML pages with clean structure and semantic tags.
* Design a responsive CSS stylesheet with modern layout patterns (Flexbox and CSS Grid).
* Implement custom CSS variables for light/dark themes and responsive typography.
* Build the 3D flashcard flip container using CSS `perspective`, `transform-style: preserve-3d`, and `transform: rotateY(180deg)`.

### Phase 2: Lightweight Backend & API Configuration
* Set up a minimal Node.js server using Express to serve static frontend files and handle API endpoints.
* Configure environment variables for Supabase and the Google Gemini API key.
* Implement PDF text extraction using a lightweight parsing library (`pdf-parse`) or stream buffers directly to the Gemini multimodal API.

### Phase 3: Dynamic MCQ Quiz Engine & Result Card
* Write vanilla JavaScript logic in `quiz.js` to manage quiz state:
  * Fetch generated questions from the backend API.
  * Render questions dynamically with radio options.
  * Handle a 15-second countdown timer with a visual progress bar.
* Build the `Quiz Result Card` modal showing the total score, percentage success rate, and question review list.
* Attach event listeners to the **"Explain Why"** buttons on missed questions to fetch and display the targeted remedial AI breakdown.

### Phase 4: Active Recall Flashcard System & SM-2 Spaced Repetition
* Build `flashcards.js` to manage the card deck and user interactions:
  * Present the front of the card with the question and a `<textarea>` input field.
  * Disable card flipping until the user submits their written answer.
  * Send the typed answer to the backend evaluation endpoint.
  * Receive the AI evaluation grade and trigger the CSS flip animation to show the reference answer, grade badge, and feedback.
* Implement the **SuperMemo (SM-2) algorithm** in JavaScript:
  * Update the card's Easiness Factor (EF) and repetition counter using the AI quality score.
  * Calculate the next review date and persist updates to Supabase.
  * Render the "Due for Review Today" deck based on scheduled dates.

### Phase 5: Multi-Language Document Explainer & Reader
* Build `reader.js` with an intuitive language picker dropdown and explanation style selector.
* Render the generated AI explanation with structured formatting, clear headings, and bullet points.
* Implement a live document query input where students can ask questions in their chosen language and receive real-time answers.

### Phase 6: 1v1 Room-Code Multiplayer Battle Arena
* Implement room code generation logic (producing random 6-character alphanumeric codes).
* Set up real-time event listeners using Supabase Realtime Channels:
  * Host creates a room code and enters the waiting lobby.
  * Friend enters the room code on their screen and triggers the start event.
  * Synchronize countdown timers and display identical questions on both screens.
  * Broadcast live score updates as each player submits their choice.
  * Render the victory podium and detailed review when all questions are answered.

### Phase 7: Polish, Accessibility, and Free Cloud Deployment
* Add keyboard shortcuts for navigation (e.g., Spacebar to flip cards, 1-4 for quiz options).
* Deploy the static frontend to Vercel or GitHub Pages.
* Deploy the Node.js backend to Render's free tier.
* Test thoroughly across mobile and desktop screen sizes.

---

## 7. Project File & Directory Structure

```
study-flashcard-ai/
├── public/                      # Static Frontend (HTML, CSS, JavaScript)
│   ├── index.html               # Main Dashboard & PDF Upload Portal
│   ├── flashcards.html          # Active Recall Flashcards (Typed Answer Box & 3D Flip)
│   ├── quiz.html                # Configurable MCQ Quiz Runner & Result Card
│   ├── reader.html              # Multi-Language PDF Explainer & Interactive Q&A
│   ├── battle.html              # 1v1 Room-Code Multiplayer Battle Arena
│   │
│   ├── css/
│   │   ├── style.css            # Base Styles, Reset, Variables & Layout
│   │   ├── flashcards.css       # 3D Flip Transitions & Card Styling
│   │   ├── quiz.css             # Stepper, Timers, Option Buttons & Result Card
│   │   └── battle.css           # Split-Screen Arena & Score Health Bars
│   │
│   └── js/
│       ├── api.js               # Centralized Fetch API Calls to Backend
│       ├── app.js               # Dashboard & File Upload Event Handlers
│       ├── flashcards.js        # Active Recall UI & Card Flipping Logic
│       ├── sm2.js               # SuperMemo (SM-2) Spaced Repetition Logic
│       ├── quiz.js              # MCQ Stepper, Scoring & AI Explain Handlers
│       ├── reader.js            # Multi-Language Explainer & Q&A Chat
│       └── battle.js            # Room Code Generation & Real-Time Sync
│
├── server/                      # Lightweight Node.js / Express Backend
│   ├── config/
│   │   ├── gemini.js            # Google AI Studio Gemini API Client
│   │   └── supabase.js          # Supabase Client Configuration
│   │
│   ├── routes/
│   │   ├── flashcardRoutes.js   # Card Generation & Semantic Answer Grading
│   │   ├── quizRoutes.js        # MCQ Quiz Generation & AI "Explain Why"
│   │   ├── readerRoutes.js      # Multi-Language Explanations & Q&A
│   │   ├── battleRoutes.js      # Room Code Creation & Matchmaking
│   │   └── uploadRoutes.js      # PDF Processing & Text Extraction
│   │
│   ├── services/
│   │   ├── geminiService.js     # Prompts for MCQs, Grading, Explanations & Languages
│   │   └── sm2Service.js        # SuperMemo Interval Calculations
│   │
│   ├── server.js                # Main Express Application & Static File Server
│   ├── .env.example             # Template for API Keys (Gemini & Supabase)
│   └── package.json             # Backend Dependencies
│
└── README.md                    # Project Documentation & Teacher Presentation Guide
```
