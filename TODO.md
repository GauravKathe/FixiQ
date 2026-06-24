# UniFix Free AI Migration TODO
✅ Step 1: Setup files created
Status: Setup → Code Edits

## Approved Plan Breakdown
**Goal**: Replace paid Gemini API with **100% free local Ollama** (no budget, response time OK).

### Step 1: ✅ Create TODO & Setup Script [Current]
- Create `TODO.md` (done).
- Create `ollama-setup.sh` (auto-install Ollama + bash-tuned model).

### Step 2: Ollama Prerequisites
- ✅ Install deps: `cd backend && npm i axios node-cache`.
- [ ] User runs `./ollama-setup.sh` (pulls `llama3.2:3b`, creates Modelfile).

### Step 3: Backend Changes
- [ ] Edit `backend/routes/ai.js`: Add Ollama handler + fallback (disabled).
- [ ] New `backend/middleware/ollamaCache.js`.
- [ ] Update `.env`: `OLLAMA_URL=http://localhost:11434`, `OLLAMA_MODEL=llama3.2:3b`.

### Step 4: Test Core Endpoints
- [ ] Test `/ai/generate`, `/review`, `/debug` with Ollama.
- [ ] Verify script output quality.

### Step 5: Frontend Updates (if needed)
- [ ] Add loading spinner for local AI.
- [ ] Toggle off Gemini.

### Step 6: Electron Integration
- [ ] Test AI debug from Electron dialogs.

**Next**: Run setup script & install deps.
