# PinMeet 2.0 – Local Starter

A local-development starter that keeps your existing Streamlit prototype separate.
Stack: React + Vite + TypeScript, FastAPI, LiveKit Cloud.

## Requirements
- Windows 10/11
- Python 3.10+
- Node.js LTS
- A LiveKit Cloud project (or self-hosted LiveKit server)

## 1. Configure backend
Open a terminal:

```powershell
cd backend
py -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
```

Edit `backend/.env` and enter your LiveKit values:
- LIVEKIT_URL: your LiveKit server URL, e.g. `wss://your-project.livekit.cloud`
- LIVEKIT_API_KEY
- LIVEKIT_API_SECRET

Never put the API secret in the frontend or share it publicly.

## 2. Start backend
From `backend` with the virtual environment active:

```powershell
uvicorn app.main:app --reload
```

API: http://localhost:8000  
API docs: http://localhost:8000/docs

## 3. Start frontend
Open a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite, normally http://localhost:5173.

## How to use
1. Click Create Meeting. The backend generates a six-digit PIN.
2. Share the PIN with participants.
3. Participants enter the PIN and a display name.
4. The host is admitted immediately. Guests are admitted immediately in this starter.
5. The app connects to LiveKit for audio/video.

## Important starter limitations
- Meeting PINs and room metadata are stored in backend memory. Restarting FastAPI clears them.
- This starter does not yet include persistent PostgreSQL storage, accounts, waiting-room approval, recording, AI summaries, virtual backgrounds, or production-grade rate limiting.
- For a real waiting room, the backend must withhold LiveKit access until the host approves a guest. Add this before using the app for sensitive meetings.
- The LiveKit API key and secret must remain backend-only.
- `localhost` is only reachable from your computer. To let other devices join, configure LAN access or a secure tunnel and update the frontend API URL and backend CORS allowlist.
- This starter is a foundation, not a production-ready Zoom replacement.

## Existing Streamlit prototype
Keep your old prototype in a separate folder. Do not overwrite or delete it.
