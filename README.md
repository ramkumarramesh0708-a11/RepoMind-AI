# RepoMind AI

RepoMind AI is a React + Node.js app for AI-assisted repository understanding. Paste a GitHub repository URL to analyze it and use built-in AI developer tools.

## Features
- **Repository analysis** — structured summary, languages, key files, and next steps.
- **AI Code Explainer** — explain a selected source file.
- **Bug Finder AI** — scan a selected file for potential bugs/risky patterns.
- **Architecture Visualizer** — generate a Mermaid architecture diagram.
- **Documentation Generator** — generate a README draft from repo context.
- **Developer Chatbot** — ask questions about the analyzed repository.

## Tech Stack
- **Frontend:** React + Vite
- **Backend:** Node.js + Express
- **Validation:** Zod
- **Logging:** Pino

## Project Structure
- `client/` — React frontend
- `server/` — Express API server
- `AGENTS.md` — project rules and architecture guidelines

## Prerequisites
- Node.js (LTS)
- npm

## Setup
1. Install server dependencies:
   ```bash
   cd server
   npm install
   ```
2. Install client dependencies:
   ```bash
   cd ../client
   npm install
   ```
3. (Optional) Create a server env file (defaults work for local dev):
   ```bash
   cd server
   copy ..\.env.example .env
   ```
   Or on macOS/Linux: `cp ../.env.example .env`

## Run (development)
Start the API server (terminal 1):
```bash
cd server
npm run dev
```

Start the React client (terminal 2):
```bash
cd client
npm run dev
```

- Client: http://localhost:5173
- API: http://localhost:5000/api/health

## Environment Variables
See `.env.example`. Key variables:
- `PORT` — API port (default `5000`)
- `CLIENT_ORIGIN` — allowed frontend origin for CORS
- `GITHUB_TOKEN` — optional, improves GitHub API rate limits
- `OPENAI_API_KEY` — optional, enables LLM-powered summaries/responses when configured

## Notes
- The app works without AI keys using deterministic/heuristic fallbacks.
- If `OPENAI_API_KEY` is set, the server uses it for higher-quality AI outputs (server-side only; keys are never exposed to the client).
- For private repos or higher GitHub rate limits, set `GITHUB_TOKEN` on the server.
"# RepoMind-AI" 
