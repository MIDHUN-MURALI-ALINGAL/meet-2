import os
import re
import secrets
import string
from datetime import datetime, timezone
from typing import Dict, Any

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from livekit import api

load_dotenv()

LIVEKIT_URL = os.getenv("LIVEKIT_URL", "").strip()
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY", "").strip()
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "").strip()
FRONTEND_ORIGIN = os.getenv("FRONTEND_ORIGIN", "http://localhost:5173").strip().rstrip("/")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()

app = FastAPI(title="PinMeet 2.0 API", version="0.2.0")
app.add_middleware(
    CORSMiddleware, allow_origins=[FRONTEND_ORIGIN], allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"],
)

meetings: Dict[str, Dict[str, Any]] = {}
active_pins = set()


class CreateMeetingRequest(BaseModel):
    title: str = Field(default="PinMeet Meeting", min_length=1, max_length=100)
    host_name: str = Field(default="Host", min_length=1, max_length=40)


class JoinMeetingRequest(BaseModel):
    pin: str = Field(pattern=r"^\d{6}$")
    display_name: str = Field(min_length=1, max_length=40)


class MeetingNotesRequest(BaseModel):
    transcript: str = Field(min_length=20, max_length=50000)
    meeting_title: str = Field(default="PinMeet Meeting", max_length=100)


def generate_pin() -> str:
    for _ in range(100):
        pin = "".join(secrets.choice(string.digits) for _ in range(6))
        if pin not in active_pins:
            return pin
    raise HTTPException(status_code=503, detail="Could not allocate a meeting PIN. Try again.")


async def create_token(room_name: str, identity: str, display_name: str) -> str:
    if not all([LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET]):
        raise HTTPException(status_code=503, detail="LiveKit is not configured. Add LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET to backend environment variables.")
    token = (api.AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
        .with_identity(identity).with_name(display_name)
        .with_grants(api.VideoGrants(room_join=True, room=room_name, can_publish=True, can_subscribe=True, can_publish_data=True)))
    return token.to_jwt()


@app.get("/")
def root():
    return {"app": "PinMeet 2.0", "status": "running"}


@app.get("/api/health")
def health():
    return {"status": "ok", "livekit_configured": bool(LIVEKIT_URL and LIVEKIT_API_KEY and LIVEKIT_API_SECRET),
            "ai_configured": bool(GEMINI_API_KEY)}


@app.post("/api/meetings")
async def create_meeting(payload: CreateMeetingRequest):
    pin = generate_pin()
    room_name = "pm-" + secrets.token_urlsafe(12).replace("-", "").replace("_", "")
    host_identity = "host-" + secrets.token_hex(6)
    meetings[pin] = {"pin": pin, "room_name": room_name, "title": payload.title,
        "host_identity": host_identity, "host_name": payload.host_name,
        "created_at": datetime.now(timezone.utc).isoformat(), "participants": 0}
    active_pins.add(pin)
    token = await create_token(room_name, host_identity, payload.host_name.strip())
    return {"pin": pin, "title": payload.title, "server_url": LIVEKIT_URL, "token": token,
            "role": "host", "display_name": payload.host_name.strip()}


@app.post("/api/meetings/join")
async def join_meeting(payload: JoinMeetingRequest):
    meeting = meetings.get(payload.pin)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting PIN not found or meeting has ended.")
    identity = "guest-" + secrets.token_hex(8)
    token = await create_token(meeting["room_name"], identity, payload.display_name.strip())
    return {"pin": payload.pin, "title": meeting["title"], "server_url": LIVEKIT_URL,
            "token": token, "role": "guest", "display_name": payload.display_name.strip()}


@app.post("/api/meetings/{pin}/end")
def end_meeting(pin: str):
    meeting = meetings.pop(pin, None)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found.")
    active_pins.discard(pin)
    return {"status": "ended"}


@app.post("/api/ai/meeting-notes")
async def generate_meeting_notes(payload: MeetingNotesRequest):
    if not GEMINI_API_KEY:
        raise HTTPException(status_code=503, detail="AI is not configured. Add GEMINI_API_KEY to the backend environment variables.")
    prompt = f"""You are PinMeet's meeting assistant. Analyze the transcript below.
Return clear, accurate meeting notes. Do not invent details or assign a person/deadline unless the transcript says so.
Use these headings in notes: Key discussion points, Decisions, Action items (Task | Owner | Deadline).
Provide a concise summary separately in JSON with keys summary and notes. Values must be strings.
Meeting title: {payload.meeting_title}
Transcript:
{payload.transcript}"""
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            response = await client.post(url, params={"key": GEMINI_API_KEY},
                json={"contents": [{"parts": [{"text": prompt}]}],
                      "generationConfig": {"responseMimeType": "application/json",
                                           "responseSchema": {"type": "OBJECT", "properties": {
                                               "summary": {"type": "STRING"}, "notes": {"type": "STRING"}},
                                               "required": ["summary", "notes"]}}})
        response.raise_for_status()
        result = response.json()
        text = result["candidates"][0]["content"]["parts"][0]["text"]
        import json
        parsed = json.loads(text)
        return {"summary": parsed.get("summary", ""), "notes": parsed.get("notes", "")}
    except httpx.HTTPStatusError as exc:
        detail = "Gemini API request failed. Check your API key, model name and quota."
        raise HTTPException(status_code=502, detail=detail) from exc
    except (KeyError, ValueError, IndexError) as exc:
        raise HTTPException(status_code=502, detail="AI returned an unexpected response. Please try again.") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Could not connect to the AI service. Please try again.") from exc
