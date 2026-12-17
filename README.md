# PinMeet 2.0 – AI + Content Studio Upgrade

React + Vite + TypeScript frontend, FastAPI backend, and LiveKit Cloud audio/video.

## Included features
- Raise hand / lower hand broadcasts to meeting participants.
- Emoji reactions broadcast to the meeting.
- Background blur, built-in virtual background, and custom image background upload (browser support required).
- Browser speech-to-text (Web Speech API; Chrome/Edge recommended).
- Gemini-powered AI meeting summary, notes, decisions, and action items.
- Download generated notes as a text file.
- **PinMeet Content Studio (Apps +):** open a YouTube video, website, PDF URL, or presentation URL in an in-meeting content panel. The selected URL is sent to other participants through LiveKit data messages, so each participant loads the same embedded content without using screen sharing.

## Important Content Studio behavior / limitations
- Content Studio displays shared content in a dedicated in-meeting stage; it does not capture or transmit the desktop/browser screen and does not replace the actual LiveKit camera track.
- Websites, PDFs and presentations are loaded independently in each browser. YouTube is the exception: it is synchronized (see **YouTube sync** below).
- Some websites prohibit iframe embedding (`X-Frame-Options` / CSP). Those sites will not open inside the panel; use an embed-friendly URL or the normal browser-tab sharing feature if you later add one.
- For PDF and presentation content, provide a public URL that permits embedding. A local file path on the host computer is not accessible to other participants.
- Only share content you have permission to show. Participants should be informed before meeting transcription is enabled.

## 1. Requirements
- Windows 10/11
- Python 3.10+
- Node.js LTS
- LiveKit Cloud project
- Gemini API key for AI notes and summaries

## 2. Backend setup
Open a terminal in the project folder:
```powershell
cd backend
py -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
```
Edit `backend/.env` and add your LiveKit credentials and Gemini API key. Keep API secrets private:
```env
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
FRONTEND_ORIGIN=http://localhost:5173
GEMINI_API_KEY=...
GEMINI_MODEL=gemini-2.5-flash
```
Start backend:
```powershell
uvicorn app.main:app --reload
```
Backend API: http://localhost:8000

## 3. Frontend setup
Open a second terminal:
```powershell
cd frontend
npm install
npm run dev
```
Open the Vite URL, normally http://localhost:5173.

## 4. AI notes
1. Join a meeting in a supported browser and allow microphone access.
2. Click **Speech-to-text**. The browser transcribes speech locally into the meeting page.
3. Click **Stop transcript** when finished.
4. Click **AI summary & actions**. The transcript is sent to the FastAPI backend and processed by Gemini.
5. View the summary, notes, decisions, and action items. Download the notes if needed.

Speech recognition uses the browser Web Speech API and is best supported in current Chrome/Edge. It captures the local browser microphone only; it does not automatically transcribe every remote participant's audio. Obtain participant consent before transcription.

## 5. Meeting controls
- **Raise hand** and emoji reactions are sent to all participants over LiveKit data messages.
- **Background** controls apply blur or a virtual background to the local camera. Processing requires browser support and can be CPU-intensive. Turn the camera on first.
- **Custom background** lets the current browser choose a local image for its own camera background. The image is not uploaded to the server.
- **Apps (+)** opens Content Studio. Select YouTube, Website/Browser, PDF, or Presentation, paste an embeddable public URL, and choose **Open for everyone**. Stop content to close it for participants.

## YouTube sync
- The presenter is the participant who opened the content. Only the presenter can play, pause, seek, change the video or stop it. Other participants' players are disabled so they follow the presenter.
- Playback actions (play, pause, seek, and a heartbeat every 5 seconds) are sent over LiveKit data messages. The YouTube IFrame Player API applies them on every participant's screen.
- Viewers correct drift automatically when it exceeds 1.5 seconds, compensating for network latency.
- A participant who joins mid-video asks the presenter for the current position and starts in sync.
- If the presenter leaves the meeting, the content closes for everyone.
- YouTube only plays videos that allow embedding. Private or restricted videos show an error.

## 6. Deploying on Render
Backend Web Service:
- Root Directory: `backend`
- Build Command: `pip install -r requirements.txt`
- Start Command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Environment variables: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `FRONTEND_ORIGIN` (exact deployed frontend URL, no trailing slash), `GEMINI_API_KEY`, and optionally `GEMINI_MODEL`.

Frontend Static Site:
- Root Directory: `frontend`
- Build Command: `npm install && npm run build`
- Publish Directory: `dist`
- Environment variable: `VITE_API_URL=https://YOUR-BACKEND.onrender.com` (no trailing slash).

After changing frontend environment variables, trigger a new frontend deploy because Vite embeds them at build time.

## Important limitations
- Meeting PINs and room metadata are stored in backend memory. A backend restart clears meetings.
- YouTube sync is implemented; PDF/PowerPoint page synchronisation, live window sharing, and complete virtual background processing are not yet implemented.
- Speech recognition depends on browser support and permission, and currently transcribes only the local browser microphone.
- AI notes require a Gemini API key and internet access. The transcript is sent to the backend and then to Google's Gemini API; obtain participant consent.
- Generated action items depend on what was said. AI can make mistakes; review notes before relying on them.
- This is an educational prototype, not a production-ready conferencing service. Add persistent database storage, access controls, retention policies, and thorough testing before real organizational use.
