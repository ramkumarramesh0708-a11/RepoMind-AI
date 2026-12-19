# AGENTS.md — RepoMind AI

## Project Overview
- **Product:** RepoMind AI
- **Purpose:** AI-assisted repository understanding and developer workflows.
- **Status note (2026-12-19):** Initial full-stack scaffold created (`client/` + `server/`). This document reflects the current baseline; update it when architecture, tooling, or commands change.

## Tech Stack (Baseline)
### Frontend
- **Framework:** React (functional components + hooks)
- **Language:** JavaScript (ES2022+) by default; TypeScript is allowed if the project is migrated (document the decision here first)
- **Build tool:** Vite (preferred for new scaffold)
- **Routing:** React Router (when multi-page navigation is introduced)
- **State management:** React local state / Context for app-level state; introduce a dedicated library (e.g., Redux Toolkit/Zustand/TanStack Query) only when complexity justifies it
- **HTTP client:** `fetch` (or a thin wrapper) with a single API client module
- **Styling:** CSS Modules or a single consistent styling approach chosen at scaffold time (avoid mixing approaches)
- **Testing:** Vitest + React Testing Library (when tests are added)

### Backend
- **Runtime:** Node.js (LTS)
- **Framework:** Express.js (REST API)
- **Language:** JavaScript (ES modules preferred) unless the project adopts TypeScript
- **Validation:** Schema validation at API boundaries (e.g., Zod/Joi) for request bodies/params/query
- **Environment config:** `dotenv`/platform env vars with a typed/config module
- **Logging:** Structured logger (e.g., pino/winston) — no raw `console.log` in production paths
- **Testing:** Vitest/Jest + Supertest for API tests (when tests are added)

### AI / Integrations (when implemented)
- Keep all AI provider calls behind a backend service layer (never from the browser directly).
- Store provider keys and secrets in environment variables only.
- Add provider-specific adapters so the rest of the app is provider-agnostic.

### Tooling & DevOps
- **Package manager:** npm (lockfiles per package; follow the committed lockfile)
- **Node version:** Node.js LTS (developed/tested with Node 24.x)
- **Linting:** ESLint (add config when linting is introduced)
- **Formatting:** Prettier (add config when formatting is introduced)
- **Version control:** Git
- **CI (when added):** run lint, test, and build on pull requests

## Project Architecture
Use a **client-server** architecture with clear boundaries:

1. **React client (`client/`)**
   - Handles UI rendering, user interaction, and client-side validation.
   - Calls backend APIs only through a shared API client layer.
   - Contains no secrets, no direct AI-provider calls, and no privileged business logic.

2. **Node.js API server (`server/`)**
   - Exposes REST endpoints under `/api`.
   - Owns authentication/authorization (when added), input validation, business logic, and AI/provider integrations.
   - Uses layered structure: `routes` -> `controllers` -> `services` -> `integrations/data-access`.

3. **Shared contracts (`shared/` optional)**
   - Shared constants/types/schemas used by both client and server (only when both sides exist and duplication is real).

### Architectural Rules
- Keep UI, business logic, and external integrations separated.
- Validate all external input at the server boundary.
- Keep functions/modules small and single-purpose.
- Prefer composition over deep inheritance.
- Do not couple React components to raw API response shapes; map/normalize in the API client or service layer.
- Do not put business logic in route handlers; route handlers should delegate to controllers/services.

## Folder Structure
Current scaffold (adjust only with a documented reason in this file):

```text
RepoMind AI/
├── AGENTS.md
├── README.md
├── .gitignore
├── .env.example                 # documents required env vars (no secrets)
├── client/                      # React frontend
│   ├── package.json
│   ├── vite.config.*
│   ├── public/
│   └── src/
│       ├── main.*
│       ├── App.*
│       ├── pages/               # route-level screens
│       ├── components/          # reusable UI components
│       ├── features/            # feature modules (UI + hooks + feature logic)
│       ├── hooks/               # shared custom hooks
│       ├── services/            # API client calls / frontend service layer
│       ├── lib/                 # utilities/helpers
│       ├── styles/              # global styles/tokens
│       ├── assets/              # static assets imported by code
│       └── tests/               # frontend tests (or colocated *.test.* files)
├── server/                      # Node.js backend
│   ├── package.json
│   └── src/
│       ├── index.*              # server entrypoint
│       ├── app.*                # express app setup
│       ├── config/              # env/config loading
│       ├── routes/              # route definitions
│       ├── controllers/         # request/response orchestration
│       ├── services/            # business logic
│       ├── integrations/        # AI providers / external APIs
│       ├── middlewares/         # auth, validation, error handling, etc.
│       ├── utils/               # shared backend helpers
│       └── tests/               # backend tests
└── shared/                      # optional shared contracts/schemas
```

### Structure Rules
- Place new code in the closest existing domain/feature folder; do not create top-level folders casually.
- Colocate tests with the code they cover or place them under the relevant `tests/` folder consistently.
- Keep configuration files at the relevant package root (`client/` or `server/`).

## Coding Standards
### General
- Write clear, readable code; prefer explicitness over cleverness.
- Use descriptive names (`userId`, `repoSummary`, `fetchRepoMetadata`) — avoid ambiguous abbreviations.
- Keep modules focused. Extract helpers when a function becomes hard to scan.
- Handle errors intentionally; never silently swallow exceptions.
- Remove dead code, unused imports, and commented-out blocks before finishing.
- Match existing project conventions first; if no convention exists, follow this document.

### JavaScript / React / Node
- Prefer `const` by default; use `let` only when reassignment is required.
- Use async/await for asynchronous flows; handle failures with `try/catch` at appropriate boundaries.
- Use pure functions for data transformation where practical.
- React components:
  - Use functional components and hooks only.
  - Keep components presentational where possible; move data fetching/business logic to hooks/services.
  - Use stable keys for lists (never array index when order can change).
  - Avoid unnecessary re-renders and oversized components.
- API/server code:
  - Return consistent JSON response shapes and HTTP status codes.
  - Centralize error handling in middleware.
  - Keep environment/config access in one config module.

### Formatting & Linting
- Follow ESLint/Prettier configuration once added.
- Do not disable lint rules globally without a documented reason.
- Prefer automated formatting over manual style tweaks.

### Comments & Documentation
- Comment *why*, not *what*, when intent is non-obvious.
- Update README/AGENTS.md when setup steps, architecture, or commands change.

## Security Practices
- **Never commit secrets.** Use `.env` files locally and `.env.example` for placeholders only.
- **Keep secrets server-side.** API keys, tokens, and provider credentials must not be exposed to the React client or browser bundle.
- **Validate and sanitize input** on the server (body, params, query, headers as needed).
- **Use least privilege** for tokens/keys and external service access.
- **Authentication/authorization (when added):** enforce on the server; never trust client-side checks alone.
- **HTTP hardening:** enable CORS with an explicit allowlist, set security headers (e.g., Helmet), and limit request payload size.
- **Dependency hygiene:** keep dependencies minimal, review new packages, and address known vulnerabilities promptly.
- **Error responses:** return safe messages to clients; do not leak stack traces, secrets, or internal system details in production.
- **Logging:** log actionable context but redact secrets, tokens, and sensitive personal data.
- **File/system access:** never use unsanitized user input in file paths, shell commands, or eval-like APIs.
- **AI-specific safety:** treat model output as untrusted input; validate/escape before rendering or executing any derived action.

## Development Rules
- **Do not break existing functionality.** Make the smallest safe change that solves the task.
- **Inspect before editing.** Understand the relevant code and existing patterns before modifying files.
- **Preserve project conventions.** Follow established naming, structure, and tooling; do not introduce a second pattern without reason.
- **No unrelated refactors.** Keep diffs focused on the requested task.
- **Environment safety:** do not overwrite or delete unfamiliar files/changes; investigate first.
- **Dependencies:** add new dependencies only when necessary; prefer built-in/platform features and existing project utilities.
- **Configuration:** document new env vars in `.env.example` and README/this file.
- **Testing/verification:** for any code change, run the relevant lint/tests/build locally when available; if not available, state what was not run.
- **API changes:** keep frontend and backend contracts in sync; update both sides in the same change.
- **Git hygiene:** use clear commit messages and keep commits scoped. Do not commit generated artifacts or secrets.
- **Commands (current):**
  - Server: `cd server && npm install` then `npm run dev` (dev, watch) / `npm run start` (prod) / `npm run check` (syntax check)
  - Client: `cd client && npm install` then `npm run dev` (dev) / `npm run build` (production build) / `npm run preview` (preview build)
  - Local URLs: client `http://localhost:5173`, API `http://localhost:5000/api/health`

## Agent Working Notes
- Before making changes, check for an existing `client/` and `server/` package and follow their scripts/config.
- If a requested change conflicts with these rules or existing behavior, prefer the safest backward-compatible approach and note the tradeoff.
- When this document drifts from the real codebase, update AGENTS.md as part of the same work.
