# ⚡ Flashiora — Intelligent Active Recall & Multiplayer Study Platform

Flashiora is an AI-powered learning management platform that converts lecture documents and study notes into 3D active recall flashcards with SuperMemo (SM-2) spaced repetition, dynamic MCQ quizzes with remedial diagnostics, multi-language document explanations (English & Roman Urdu), and 1v1 real-time multiplayer quiz battles.

---

## 🌟 Key Features

- **🎴 3D Active Recall Flashcards & SM-2 Scheduler**: Flip animation enforced only after submitting a written retrieval answer, semantically evaluated by AI and scheduled via the SuperMemo (SM-2) algorithm.
- **📝 Dynamic MCQ Quiz Engine**: Timed multiple-choice quizzes with visual countdown progress bars and on-demand **"Explain Why"** remedial AI diagnostics.
- **📖 Multi-Language Explainer & PDF Reader**: Summarize and chat with uploaded documents in both **English** and **Roman Urdu**.
- **⚔️ 1v1 Real-Time Multiplayer Battle Arena**: Challenge classmates with 6-character room codes, live score synchronization, and victory podiums.
- **☁️ Supabase Cloud Database**: Real-time cloud persistence for decks, cards, review histories, quiz results, explanations, and global leaderboards.
- **🌓 Dark / Light Theme & Keyboard Shortcuts**: Full accessibility with keyboard navigation (1-4 for options, Spacebar to flip, Ctrl+Enter to submit).

---

## 🛠️ Tech Stack

- **Frontend**: Semantic HTML5, CSS3 Variables, Vanilla JavaScript (Zero bloated frameworks).
- **Backend**: Node.js HTTP Server (`server/server.js`) with PDF text extraction and Google Gemini AI proxy.
- **Database & Auth**: [Supabase Cloud](https://supabase.com) (PostgreSQL, Row Level Security, Supabase Auth).
- **Deployment**: [Vercel](https://vercel.com) (Frontend) & [Render](https://render.com) (Backend).

