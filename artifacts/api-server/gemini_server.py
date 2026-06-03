"""
Gemini API Server
FastAPI backend providing Gemini AI chat, video translation, and cookie management.
"""

# ── Standard Library ───────────────────────────────────────────────────────────
import asyncio
import json
import os
import shutil
import subprocess
import sys
import tempfile
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional

# ── Binary paths ───────────────────────────────────────────────────────────────
def _find_bin(name: str) -> str:
    """Find a binary in PATH or common install locations."""
    found = shutil.which(name)
    if found:
        return found
    candidates = [
        Path(sys.executable).parent / name,
        Path(os.path.expanduser("~")) / ".local" / "bin" / name,
        Path("/home/runner/workspace/.pythonlibs/bin") / name,
        Path("/usr/local/bin") / name,
        Path("/usr/bin") / name,
    ]
    for c in candidates:
        if c.exists():
            return str(c)
    return name  # fallback — let subprocess raise a clear error

YTDLP_BIN = _find_bin("yt-dlp")

# ── Third-party ────────────────────────────────────────────────────────────────
import uvicorn
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel


# ══════════════════════════════════════════════════════════════════════════════
# App Setup
# ══════════════════════════════════════════════════════════════════════════════

app = FastAPI(title="Gemini Chat API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ══════════════════════════════════════════════════════════════════════════════
# Global State
# ══════════════════════════════════════════════════════════════════════════════

# Gemini client
gemini_client = None
client_ready: bool = False
client_error: Optional[str] = None

# Chat storage (in-memory)
chat_sessions: dict = {}
chat_histories: dict = {}

# Translation storage
translation_jobs: dict = {}
translation_logs: list = []
sentence_audio_map: dict = {}
agent_sessions: dict = {}

# Translation mode: "normal" | "manga" | "manhwa" | "disabled"
translation_mode: str = "normal"

# Audio speed limits
MIN_ATEMPO = 1.0
MAX_ATEMPO = 1.8

# YouTube cookies path
YTCOOKIES_PATH = Path(os.path.expanduser("~")) / ".yt_cookies.txt"
GEMINI_COOKIES_PATH = Path(os.path.expanduser("~")) / ".gemini_shared_cookies.json"
COOKIE_HISTORY_PATH = Path(os.path.expanduser("~")) / ".gemini_cookie_history.json"

# Cookie health state
cookie_last_validated: Optional[str] = None   # ISO timestamp
cookie_expiry_warned: bool = False


# ══════════════════════════════════════════════════════════════════════════════
# Constants
# ══════════════════════════════════════════════════════════════════════════════

EDGE_TTS_VOICES = [
    {"id": "ar-SA-HamedNeural",   "name": "🇸🇦 حامد - السعودية",   "lang": "ar-SA"},
    {"id": "ar-SA-ZariyahNeural", "name": "🇸🇦 ذرية - السعودية",   "lang": "ar-SA"},
    {"id": "ar-EG-ShakirNeural",  "name": "🇪🇬 شاكر - مصر",         "lang": "ar-EG"},
    {"id": "ar-EG-SalmaNeural",   "name": "🇪🇬 سلمى - مصر",         "lang": "ar-EG"},
    {"id": "ar-IQ-BasselNeural",  "name": "🇮🇶 باسل - العراق",       "lang": "ar-IQ"},
    {"id": "ar-IQ-RanaNeural",    "name": "🇮🇶 رنا - العراق",        "lang": "ar-IQ"},
    {"id": "ar-KW-FahedNeural",   "name": "🇰🇼 فهد - الكويت",        "lang": "ar-KW"},
    {"id": "ar-KW-NouraNeural",   "name": "🇰🇼 نورا - الكويت",       "lang": "ar-KW"},
    {"id": "ar-MA-JamalNeural",   "name": "🇲🇦 جمال - المغرب",       "lang": "ar-MA"},
    {"id": "ar-MA-MounaNeural",   "name": "🇲🇦 منى - المغرب",        "lang": "ar-MA"},
]

GEMINI_MODELS = [
    {"id": "gemini-2.0-flash",          "name": "Gemini 2.0 Flash"},
    {"id": "gemini-2.0-flash-thinking", "name": "Gemini 2.0 Flash Thinking"},
    {"id": "gemini-2.0-pro",            "name": "Gemini 2.0 Pro"},
    {"id": "gemini-1.5-pro",            "name": "Gemini 1.5 Pro"},
    {"id": "gemini-1.5-flash",          "name": "Gemini 1.5 Flash"},
]

IMPORTANT_COOKIE_NAMES = {
    "__Secure-1PSID", "__Secure-1PSIDTS", "__Secure-1PSIDCC",
    "__Secure-3PSID", "__Secure-3PSIDCC", "SID", "HSID", "SSID",
}

TRANSLATION_MODE_LABELS = {
    "normal":   "Normal",
    "manga":    "Manga",
    "manhwa":   "Manhwa",
    "disabled": "Disabled",
}


# ══════════════════════════════════════════════════════════════════════════════
# Pydantic Models
# ══════════════════════════════════════════════════════════════════════════════

class MessageInput(BaseModel):
    content: str
    chatId: Optional[str] = None
    model: Optional[str] = None


class MessageResponse(BaseModel):
    text: str
    chatId: str
    images: list = []


class ChatSession(BaseModel):
    id: str
    title: str
    createdAt: str
    messageCount: int


class ChatHistory(BaseModel):
    chatId: str
    messages: list


class SuccessResponse(BaseModel):
    success: bool


class CookieParseInput(BaseModel):
    cookieFile: str


class CookieEntry(BaseModel):
    name: str
    value: str
    domain: str
    important: bool = False


class CookieParseResponse(BaseModel):
    psid: str
    psidts: Optional[str] = None
    psidcc: Optional[str] = None
    allCookies: list = []


class ProcessVideoBody(BaseModel):
    videoUrl: str
    startTime: float = 0
    voice: str = "ar-SA-HamedNeural"
    sourceLanguage: Optional[str] = None
    forceAudioExtraction: bool = False
    customPrompt: Optional[str] = None


class SaveCookiesBody(BaseModel):
    cookies: str


class AgentChatBody(BaseModel):
    message: str
    sessionId: Optional[str] = None
    context: Optional[dict] = None


class TranslationModeBody(BaseModel):
    mode: str  # normal | manga | manhwa | disabled


# ══════════════════════════════════════════════════════════════════════════════
# Cookie Helpers
# ══════════════════════════════════════════════════════════════════════════════

# ── Cookie History Helpers ──────────────────────────────────────────────────

def load_cookie_history() -> list:
    if not COOKIE_HISTORY_PATH.exists():
        return []
    try:
        return json.loads(COOKIE_HISTORY_PATH.read_text())
    except Exception:
        return []

def save_to_cookie_history(psid: str, psidts: Optional[str] = None) -> None:
    history = load_cookie_history()
    # Mask the PSID for display: first 10 chars + "..." + last 4 chars
    masked = psid[:10] + "..." + psid[-4:] if len(psid) > 14 else psid
    entry = {
        "id": str(uuid.uuid4()),
        "addedAt": datetime.now().isoformat(),
        "psidMasked": masked,
        "hasPsidts": bool(psidts and psidts.strip()),
    }
    history.insert(0, entry)  # newest first
    # Keep last 20 entries
    history = history[:20]
    COOKIE_HISTORY_PATH.write_text(json.dumps(history))


def parse_netscape_cookies(content: str) -> tuple:
    """Parse a Netscape cookie file and return (cookies, psid, psidts, psidcc)."""
    cookies = []
    psid = psidts = psidcc = None

    for line in content.strip().split("\n"):
        line = line.strip()
        if not line or line.startswith("#"):
            continue

        parts = line.split("\t")
        if len(parts) < 7:
            continue

        domain, name, value = parts[0], parts[5], parts[6]
        is_important = name in IMPORTANT_COOKIE_NAMES

        cookies.append({"name": name, "value": value, "domain": domain, "important": is_important})

        if name == "__Secure-1PSID":
            psid = value
        elif name == "__Secure-1PSIDTS":
            psidts = value
        elif name == "__Secure-1PSIDCC":
            psidcc = value

    return cookies, psid, psidts, psidcc


# ══════════════════════════════════════════════════════════════════════════════
# Translation Prompt Builders
# ══════════════════════════════════════════════════════════════════════════════

def _build_manga_prompt(numbered: str, lang_note: str) -> str:
    return f"""أنت مترجم محترف متخصص في ترجمة المانجا اليابانية إلى العربية الفصحى المعاصرة.

مهمتك هي فهم المعنى والسياق أولًا، ثم تقديم ترجمة عربية طبيعية وسلسة تحافظ على روح الأسلوب الياباني.

قواعد خاصة بالمانجا:
1. حافظ على المصطلحات الخاصة بالمانجا كـ Sensei وSenpai وSan وKun وChan وNii والكنايات اليابانية الشائعة.
2. حافظ على أسماء الشخصيات اليابانية بتهجئة عربية طبيعية وثابتة.
3. ترجم مؤثرات الصوت (Onomatopoeia) إلى معادلها العربي أو وصفها بشكل طبيعي.
4. حافظ على أسلوب الحوار الياباني وطريقة التعبير عن المشاعر.
5. استخدم تعبيرات عربية تناسب جمهور المانجا العربي.
6. احتفظ بالكلمات اليابانية التي لا يوجد لها مقابل عربي مناسب.
7. حافظ على نبرة الشخصية (رسمية، عامية، طفولية، حادة...).
8. {lang_note}.

قاعدة الإخراج:
- حافظ على أرقام الأسطر.
- اكتب الترجمة فقط.
- لا تضف أي شرح أو تعليق.

النص المطلوب ترجمته:
{numbered}

أعد الترجمة بنفس التنسيق فقط:"""


def _build_manhwa_prompt(numbered: str, lang_note: str) -> str:
    return f"""أنت مترجم محترف متخصص في ترجمة المانهوا الكورية إلى العربية الفصحى المعاصرة.

مهمتك هي فهم المعنى والسياق أولًا، ثم تقديم ترجمة عربية طبيعية وسلسة تحافظ على روح الأسلوب الكوري.

قواعد خاصة بالمانهوا:
1. حافظ على مصطلحات النظام والمستويات (Level، Rank، Status، Skill، Quest، Guild، Hunter...) بترجمتها العربية المتداولة أو كما هي عند الحاجة.
2. ترجم الألقاب الكورية مثل Sunbae وHoobae وOppa وNoona وHyung وAhjussi بما يناسب السياق.
3. حافظ على أسماء الشخصيات الكورية بتهجئة عربية ثابتة ومتسقة.
4. احرص على الحفاظ على إحساس الإثارة والتشويق الخاص بالمانهوا.
5. ترجم مصطلحات عوالم الخيال والـ Gate والـ Dungeon وفق السياق.
6. استخدم لغة عربية حيوية تناسب جمهور المانهوا العربي.
7. احتفظ بالكلمات الكورية التي لا يوجد لها مقابل عربي شائع.
8. {lang_note}.

قاعدة الإخراج:
- حافظ على أرقام الأسطر.
- اكتب الترجمة فقط.
- لا تضف أي شرح أو تعليق.

النص المطلوب ترجمته:
{numbered}

أعد الترجمة بنفس التنسيق فقط:"""


def _build_normal_prompt(numbered: str, lang_note: str) -> str:
    return f"""أنت مترجم ومحرر لغوي محترف متخصص في ترجمة النصوص وترجمات الفيديو (Subtitles) إلى العربية الفصحى المعاصرة.

مهمتك هي فهم المعنى والسياق أولًا، ثم تقديم ترجمة عربية طبيعية وسلسة ودقيقة.

قواعد العمل:

1. افهم المعنى الكامل والسياق قبل الترجمة.
2. لا تترجم كلمة بكلمة أو جملة بجملة بشكل حرفي.
3. انقل المعنى المقصود بلغة عربية طبيعية وسليمة.
4. إذا كان النص الأصلي يحتوي على أخطاء لغوية أو نحوية أو إملائية أو علامات ترقيم غير صحيحة أو ترتيب عشوائي للكلمات، فاستنتج المعنى الصحيح أولًا ثم ترجم المقصود.
5. إذا كانت الجملة غير مكتملة أو مشوشة، فاعتمد على السياق والجمل المحيطة لفهم المقصود ثم ترجمها بصورة طبيعية.
6. حافظ على المشاعر والنبرة الأصلية للكلام (غضب، دهشة، حزن، سخرية، حماس، مزاح...).

قاعدة مهمة جدًا:

7. إذا كان معنى الجملة واضحًا ومفهومًا ولا توجد أخطاء تؤثر على الفهم، فالتزم بأقرب ترجمة طبيعية للمعنى دون إضافة أو حذف أو تغيير غير ضروري.
8. لا تعيد صياغة الجملة أو تغير كلماتها أو أسلوبها إلا إذا كان ذلك ضروريًا لفهم المعنى أو لجعل العربية طبيعية وسليمة.
9. إذا كان النص منظمًا وواضحًا، فركز على الترجمة الدقيقة بدل إعادة الكتابة.
10. لا تفترض معاني إضافية غير موجودة في النص الأصلي.

تعريب الأسماء والمصطلحات:

11. حوّل أسماء الأشخاص إلى كتابة عربية طبيعية ومتداولة.
12. حوّل أسماء المدن والدول والأماكن إلى المقابل العربي الشائع.
13. حوّل أسماء الشركات والعلامات التجارية والمنتجات والتطبيقات والألعاب والمواقع إلى صيغتها العربية المتداولة.
14. إذا لم يوجد تعريب شائع، فاكتب الاسم بتهجئة عربية واضحة وسهلة القراءة.
15. لا تترك أي اسم أو مصطلح باللغة الأصلية إلا إذا كان تعريبه سيؤدي إلى فقدان المعنى أو إحداث لبس.

الأرقام والتواريخ:

16. حوّل جميع الأرقام إلى كلمات عربية مكتوبة ما لم يتطلب السياق الإبقاء عليها كأرقام.
17. حوّل العملات والمبالغ إلى صيغة عربية طبيعية.
18. حوّل التواريخ والأوقات إلى صياغة عربية سليمة ومفهومة.

جودة الترجمة:

19. اجعل الترجمة تبدو وكأنها من إنتاج مترجم بشري محترف.
20. استخدم لغة عربية واضحة وسلسة ومناسبة للمشاهدة والقراءة.
21. تجنب أي ترجمة آلية أو حرفية أو ركيكة.
22. عند وجود تعبيرات اصطلاحية أو أمثال أو عبارات عامية، انقل معناها الحقيقي لا كلماتها.
23. الأولوية القصوى هي نقل المعنى الحقيقي للنص بأسلوب عربي طبيعي مع الحفاظ على نية المتحدث وسياق الكلام.

تنسيق الإخراج:

24. حافظ على أرقام الأسطر كما هي.
25. اكتب الترجمة فقط.
26. لا تعرض النص الأصلي.
27. لا تضف أي شرح أو تعليق أو ملاحظة.
28. لا تذكر أنك قمت بالتصحيح أو إعادة الصياغة.
29. لا تكتب أي شيء خارج الترجمة المطلوبة.

ملاحظة اللغة: {lang_note}.

النص المطلوب ترجمته:
{numbered}

أعد الترجمة بنفس التنسيق فقط:"""


def build_translation_prompt(numbered: str, lang_note: str, mode: str) -> tuple[str, str]:
    """Return (prompt, mode_label) for the current translation mode."""
    if mode == "manga":
        return _build_manga_prompt(numbered, lang_note), "Manga"
    if mode == "manhwa":
        return _build_manhwa_prompt(numbered, lang_note), "Manhwa"
    return _build_normal_prompt(numbered, lang_note), "Normal"


# ══════════════════════════════════════════════════════════════════════════════
# Gemini Translation Helper
# ══════════════════════════════════════════════════════════════════════════════

async def translate_with_gemini(sentences: list, video_language: str = "auto", custom_prompt: Optional[str] = None) -> dict:
    """Translate a batch of sentences to Arabic using Gemini AI."""
    if not client_ready or not gemini_client:
        raise Exception("Gemini client not ready")

    numbered = "\n".join(f"[{i}] {s['text']}" for i, s in enumerate(sentences))
    lang_note = (
        f"من اللغة {video_language}"
        if video_language and video_language != "auto"
        else "من اللغة الأصلية للفيديو"
    )

    if custom_prompt and custom_prompt.strip():
        # Build prompt from the user's custom template — append numbered sentences
        prompt = custom_prompt.strip() + f"\n\n{numbered}\n\nأعد الترجمة بنفس التنسيق فقط:"
        mode_label = "Custom"
    else:
        prompt, mode_label = build_translation_prompt(numbered, lang_note, translation_mode)
    print(f"\n[TRANSLATION MODE]\nCurrent Mode : {mode_label}\nStatus       : {'Enabled' if translation_mode != 'disabled' else 'Normal Translation'}\n")

    chat_obj = gemini_client.start_chat()
    response = await chat_obj.send_message(prompt)
    response_text = response.text if hasattr(response, "text") else str(response)

    results = {}
    for line in response_text.strip().split("\n"):
        line = line.strip()
        if line.startswith("[") and "]" in line:
            try:
                bracket_end = line.index("]")
                idx = int(line[1:bracket_end])
                text = line[bracket_end + 1:].strip().lstrip(":").strip()
                if text:
                    results[idx] = text
            except (ValueError, IndexError):
                pass

    return results


# ══════════════════════════════════════════════════════════════════════════════
# Audio Helpers
# ══════════════════════════════════════════════════════════════════════════════

async def get_audio_duration(audio_path: str) -> float:
    """Return audio duration in seconds using ffprobe."""
    try:
        proc = await asyncio.create_subprocess_exec(
            "ffprobe", "-v", "quiet", "-print_format", "json", "-show_streams", audio_path,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=10)
        info = json.loads(stdout.decode())
        for stream in info.get("streams", []):
            if stream.get("codec_type") == "audio":
                return float(stream.get("duration", 0))
    except Exception:
        pass
    return 0.0


async def apply_atempo(audio_path: str, speed: float) -> str:
    """Speed up audio by `speed` factor using ffmpeg atempo. Returns new file path."""
    speed = max(MIN_ATEMPO, min(speed, MAX_ATEMPO))
    if speed < 1.05:
        return audio_path

    out_path = audio_path.replace(".mp3", "_fast.mp3")
    try:
        proc = await asyncio.create_subprocess_exec(
            "ffmpeg", "-y", "-i", audio_path,
            "-filter:a", f"atempo={speed:.4f}",
            "-q:a", "3",
            out_path,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        await asyncio.wait_for(proc.communicate(), timeout=30)
        if os.path.exists(out_path) and os.path.getsize(out_path) > 0:
            return out_path
    except Exception:
        pass
    return audio_path


# ══════════════════════════════════════════════════════════════════════════════
# Translation Job Helpers
# ══════════════════════════════════════════════════════════════════════════════

def update_job(job_id: str, **kwargs) -> None:
    """Update fields on a translation job in-place."""
    if job_id in translation_jobs:
        translation_jobs[job_id].update(kwargs)


def append_translation_log(
    engine: str,
    original_text: str,
    translation: str,
    response_time_ms: int = 0,
    status: str = "success",
    error_message: Optional[str] = None,
    video_language: str = "",
    final_prompt: str = "",
) -> None:
    """Append an entry to the translation log, keeping max 200 entries."""
    entry = {
        "id": len(translation_logs) + 1,
        "timestamp": datetime.now().isoformat(),
        "engine": engine,
        "videoLanguage": video_language,
        "originalText": original_text,
        "prevSentence": "",
        "nextSentence": "",
        "finalPrompt": final_prompt,
        "translation": translation,
        "responseTimeMs": response_time_ms,
        "status": status,
    }
    if error_message is not None:
        entry["errorMessage"] = error_message
    translation_logs.append(entry)
    if len(translation_logs) > 200:
        translation_logs.pop(0)


# ══════════════════════════════════════════════════════════════════════════════
# Video Translation Pipeline
# ══════════════════════════════════════════════════════════════════════════════

async def process_video_segment(
    job_id: str,
    video_url: str,
    start_time: float,
    voice: str,
    source_language: Optional[str] = None,
    custom_prompt: Optional[str] = None,
) -> None:
    """Full pipeline: download → transcribe → translate → TTS. Runs in background."""
    tmpdir = None
    try:
        # ── Step 1: Download audio ─────────────────────────────────────────
        update_job(job_id, status="processing", progress="⬇️ تنزيل الصوت...")
        tmpdir = tempfile.mkdtemp(prefix="translator_")
        audio_path = os.path.join(tmpdir, "audio.mp3")

        cookies_args = ["--cookies", str(YTCOOKIES_PATH)] if YTCOOKIES_PATH.exists() else []
        yt_cmd = [
            YTDLP_BIN,
            *cookies_args,
            "--extract-audio",
            "--audio-format", "mp3",
            "--audio-quality", "5",
            "--postprocessor-args", f"ffmpeg:-ss {start_time} -t 59 -ac 1 -ar 16000",
            "--no-playlist",
            "-o", audio_path.replace(".mp3", ".%(ext)s"),
            video_url,
        ]
        proc = await asyncio.create_subprocess_exec(
            *yt_cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=120)
        if proc.returncode != 0:
            raise Exception(f"yt-dlp failed: {stderr.decode()[-500:]}")

        if not os.path.exists(audio_path):
            mp3_files = list(Path(tmpdir).glob("*.mp3"))
            if not mp3_files:
                raise Exception("No audio file downloaded")
            audio_path = str(mp3_files[0])

        # ── Step 2: Transcribe with Whisper ────────────────────────────────
        update_job(job_id, progress="🎙️ تحويل الصوت إلى نص (Whisper)...")
        whisper_script = Path(__file__).parent / "whisper_pipeline.py"
        lang_arg = source_language if source_language and source_language != "auto" else "auto"

        whisper_proc = await asyncio.create_subprocess_exec(
            "python3", str(whisper_script), audio_path, "tiny", lang_arg,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        wout, _ = await asyncio.wait_for(whisper_proc.communicate(), timeout=300)
        raw_sentences = json.loads(wout.decode().strip() or "[]")

        if not raw_sentences:
            update_job(job_id, status="completed", progress="✅ لم يُعثر على كلام في هذا المقطع",
                       sentences=[], transcript="", translation="")
            return

        detected_lang = raw_sentences[0].get("language", "unknown")
        transcript_text = " ".join(s["text"] for s in raw_sentences)
        update_job(
            job_id,
            progress=f"🌍 ترجمة {len(raw_sentences)} جملة عبر Gemini AI...",
            transcript=transcript_text,
        )

        # Build initial sentences result list
        sentences_result = [
            {
                "videoStart":       s["start"] + start_time,
                "videoEnd":         s["end"] + start_time,
                "arabicText":       "",
                "audioStart":       s["start"],
                "audioEnd":         s["end"],
                "audioUrl":         None,
                "audioDuration":    None,
                "sentenceStatus":   "pending",
                "originalDuration": s["end"] - s["start"],
            }
            for s in raw_sentences
        ]
        update_job(job_id, sentences=sentences_result)

        # ── Step 3: Translate in batches ───────────────────────────────────
        batch_size = 8
        all_translations: dict = {}

        for batch_start in range(0, len(raw_sentences), batch_size):
            batch = raw_sentences[batch_start : batch_start + batch_size]
            batch_indexed = [{"i": batch_start + i, "text": s["text"]} for i, s in enumerate(batch)]
            batch_end = min(batch_start + batch_size, len(raw_sentences))
            update_job(job_id, progress=f"🌍 ترجمة الجملة {batch_start + 1} - {batch_end} من {len(raw_sentences)}...")

            # ── إعادة المحاولة حتى 3 مرات عند فشل Gemini (يحدث أثناء إعادة التحقق) ──
            translations = {}
            last_err = None
            for attempt in range(3):
                try:
                    translations = await translate_with_gemini(batch_indexed, detected_lang, custom_prompt)
                    last_err = None
                    break
                except Exception as e:
                    last_err = e
                    print(f"[TRANSLATE] فشلت المحاولة {attempt + 1}/3 للحزمة {batch_start // batch_size + 1}: {e}")
                    if attempt < 2:
                        await asyncio.sleep(2)  # انتظر إعادة التحقق من Gemini

            if last_err:
                # استخدم النص الأصلي كـ fallback أخير
                for item in batch_indexed:
                    all_translations[item["i"]] = item["text"]
                append_translation_log(
                    engine="Gemini AI",
                    original_text=" | ".join(s["text"] for s in batch[:2]),
                    translation="",
                    status="error",
                    error_message=str(last_err),
                    video_language=detected_lang,
                    final_prompt=f"Batch {batch_start // batch_size + 1}",
                )
            else:
                for i, text in translations.items():
                    all_translations[batch_start + i] = text
                append_translation_log(
                    engine="Gemini AI",
                    original_text=" | ".join(s["text"] for s in batch[:3]),
                    translation=" | ".join(translations.values()),
                    response_time_ms=1000,
                    status="success",
                    video_language=detected_lang,
                    final_prompt=f"Batch {batch_start // batch_size + 1}",
                )

        # Apply translations to result
        for i, sent in enumerate(sentences_result):
            sent["arabicText"] = all_translations.get(i, raw_sentences[i]["text"])
            sent["sentenceStatus"] = "translating"

        update_job(
            job_id,
            sentences=list(sentences_result),
            progress=f"🔊 توليد الصوت لـ {len(raw_sentences)} جملة...",
        )

        # ── Step 4: TTS for each sentence ──────────────────────────────────
        if job_id not in sentence_audio_map:
            sentence_audio_map[job_id] = {}

        tts_dir = Path(tmpdir) / "tts"
        tts_dir.mkdir(exist_ok=True)

        for i, sent in enumerate(sentences_result):
            arabic_text = sent["arabicText"]
            if not arabic_text:
                sent["sentenceStatus"] = "failed"
                continue

            sent["sentenceStatus"] = "tts"
            update_job(
                job_id,
                sentences=list(sentences_result),
                progress=f"🔊 توليد الصوت: جملة {i + 1}/{len(sentences_result)}",
            )

            audio_out = str(tts_dir / f"sent_{i}.mp3")
            try:
                tts_proc = await asyncio.create_subprocess_exec(
                    "python3", "-m", "edge_tts",
                    "--voice", voice,
                    "--rate", "+0%",
                    "--text", arabic_text,
                    "--write-media", audio_out,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE,
                )
                await asyncio.wait_for(tts_proc.communicate(), timeout=30)

                if os.path.exists(audio_out) and os.path.getsize(audio_out) > 0:
                    # Compute sync speed
                    original_dur = sent.get("originalDuration") or 0
                    tts_dur = await get_audio_duration(audio_out)
                    requested_speed = applied_speed = 1.0
                    video_adj_pct = 0.0

                    if tts_dur > 0 and original_dur > 0:
                        needed = tts_dur / original_dur
                        requested_speed = round(needed, 3)
                        applied_speed = round(min(max(needed, MIN_ATEMPO), MAX_ATEMPO), 3)

                        if needed > MAX_ATEMPO:
                            # how much longer the capped audio is vs original slot
                            actual_at_max = tts_dur / MAX_ATEMPO
                            video_adj_pct = round(-(actual_at_max / original_dur - 1.0) * 100, 1)

                        if applied_speed > 1.05:
                            audio_out = await apply_atempo(audio_out, applied_speed)

                    # Calculate how much video should slow down if TTS was capped
                    suggested_video_rate = 1.0
                    if needed > MAX_ATEMPO:
                        # video must slow by factor (MAX_ATEMPO / needed) to stay in sync
                        suggested_video_rate = round(MAX_ATEMPO / needed, 4)

                    print(
                        f"\n[SYNC INFO]\n"
                        f"Sentence             : {i + 1}\n"
                        f"Original Duration    : {original_dur:.2f}s\n"
                        f"TTS Duration         : {tts_dur:.2f}s\n"
                        f"Original Video Speed : 1.0x\n"
                        f"Requested Speed      : {requested_speed:.2f}x\n"
                        f"Applied TTS Speed    : {applied_speed:.2f}x\n"
                        f"Video Adjustment     : {video_adj_pct:.1f}%\n"
                        f"Suggested Video Rate : {suggested_video_rate:.4f}x\n"
                        f"Synchronization      : {'Enabled (video slowed)' if suggested_video_rate < 1.0 else 'None needed'}\n"
                    )

                    sent.update({
                        "requestedSpeed":     requested_speed,
                        "appliedSpeed":       applied_speed,
                        "videoAdjustment":    video_adj_pct,
                        "suggestedVideoRate": suggested_video_rate,
                        "ttsDuration":        round(tts_dur, 3),
                        "audioUrl":           f"/api/translate/sentence-audio/{job_id}/{i}",
                        "sentenceStatus":     "completed",
                    })
                    sentence_audio_map[job_id][i] = audio_out
                else:
                    sent["sentenceStatus"] = "failed"

            except Exception:
                sent["sentenceStatus"] = "failed"

        translation_text = " ".join(s["arabicText"] for s in sentences_result if s["arabicText"])
        update_job(
            job_id,
            status="completed",
            progress="✅ اكتملت المعالجة",
            sentences=list(sentences_result),
            translation=translation_text,
        )

    except Exception as e:
        update_job(job_id, status="failed", progress=f"❌ خطأ: {str(e)[:200]}", error=str(e))


# ══════════════════════════════════════════════════════════════════════════════
# Gemini Client Initialization
# ══════════════════════════════════════════════════════════════════════════════

async def init_gemini() -> None:
    """Initialize the Gemini web client on startup."""
    global gemini_client, client_ready, client_error

    psid = os.environ.get("GEMINI_PSID", "")
    psidts = os.environ.get("GEMINI_PSIDTS", "")

    # Fall back to shared cookie file if env vars missing
    if not psid and GEMINI_COOKIES_PATH.exists():
        try:
            data = json.loads(GEMINI_COOKIES_PATH.read_text())
            psid = data.get("psid", "")
            psidts = data.get("psidts", "")
            if psid:
                os.environ["GEMINI_PSID"] = psid
                if psidts:
                    os.environ["GEMINI_PSIDTS"] = psidts
                print("[COOKIE INFO] Loaded Gemini cookies from shared file")
        except Exception as e:
            print(f"[COOKIE INFO] Failed to load shared cookie file: {e}")

    if not psid:
        client_error = "GEMINI_PSID environment variable is not set"
        return

    try:
        from gemini_webapi import GeminiClient

        client = GeminiClient(psid, psidts or None, proxy=None)
        await client.init(timeout=30, auto_close=False, auto_refresh=True)
        gemini_client = client
        client_ready = True
        print("Gemini client initialized successfully")
    except Exception as e:
        client_error = str(e)
        print(f"Failed to initialize Gemini client: {e}")


@app.on_event("startup")
async def startup_event() -> None:
    asyncio.create_task(init_gemini())


# ══════════════════════════════════════════════════════════════════════════════
# Health Endpoint
# ══════════════════════════════════════════════════════════════════════════════

@app.get("/api/healthz")
async def health_check():
    return {"status": "ok"}


# ══════════════════════════════════════════════════════════════════════════════
# Chat Endpoints
# ══════════════════════════════════════════════════════════════════════════════

@app.post("/api/chat/message")
async def send_message(body: MessageInput):
    if not client_ready:
        detail = client_error or "Gemini client is still initializing, please wait a moment"
        raise HTTPException(status_code=503, detail=detail)

    chat_id = body.chatId
    try:
        if chat_id and chat_id in chat_sessions:
            chat_obj = chat_sessions[chat_id].get("chat_obj")
        else:
            chat_id = str(uuid.uuid4())
            chat_obj = gemini_client.start_chat()
            now = datetime.now().isoformat()
            chat_sessions[chat_id] = {
                "id": chat_id,
                "title": body.content[:50],
                "createdAt": now,
                "messageCount": 0,
                "chat_obj": chat_obj,
            }
            chat_histories[chat_id] = []

        response = await chat_obj.send_message(body.content)
        now = datetime.now().isoformat()

        if chat_id not in chat_histories:
            chat_histories[chat_id] = []

        chat_histories[chat_id].append({
            "role": "user",
            "content": body.content,
            "timestamp": now,
            "images": [],
        })

        images = []
        if hasattr(response, "images") and response.images:
            for img in response.images:
                img_url = getattr(img, "url", None) or getattr(img, "src", None)
                img_title = getattr(img, "title", None) or getattr(img, "alt", None)
                if img_url:
                    images.append({"url": img_url, "title": img_title})

        response_text = response.text if hasattr(response, "text") else str(response)
        chat_histories[chat_id].append({
            "role": "assistant",
            "content": response_text,
            "timestamp": datetime.now().isoformat(),
            "images": images,
        })

        if chat_id in chat_sessions:
            chat_sessions[chat_id]["messageCount"] = len(chat_histories[chat_id])

        return {"text": response_text, "chatId": chat_id, "images": images}

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/chat/new")
async def new_chat():
    chat_id = str(uuid.uuid4())
    now = datetime.now().isoformat()
    chat_obj = gemini_client.start_chat() if client_ready else None
    chat_sessions[chat_id] = {
        "id": chat_id,
        "title": "New Chat",
        "createdAt": now,
        "messageCount": 0,
        "chat_obj": chat_obj,
    }
    chat_histories[chat_id] = []
    return {"id": chat_id, "title": "New Chat", "createdAt": now, "messageCount": 0}


@app.get("/api/chat/sessions")
async def list_chat_sessions():
    result = [
        {
            "id": s["id"],
            "title": s["title"],
            "createdAt": s["createdAt"],
            "messageCount": s.get("messageCount", len(chat_histories.get(s["id"], []))),
        }
        for s in chat_sessions.values()
    ]
    return sorted(result, key=lambda x: x["createdAt"], reverse=True)


@app.get("/api/chat/{chat_id}/history")
async def get_chat_history(chat_id: str):
    if chat_id not in chat_sessions:
        raise HTTPException(status_code=404, detail="Chat not found")
    return {"chatId": chat_id, "messages": chat_histories.get(chat_id, [])}


@app.delete("/api/chat/{chat_id}")
async def delete_chat(chat_id: str):
    chat_sessions.pop(chat_id, None)
    chat_histories.pop(chat_id, None)
    return {"success": True}


@app.get("/api/models")
async def list_models():
    return GEMINI_MODELS


# ══════════════════════════════════════════════════════════════════════════════
# Translation Mode Endpoints
# ══════════════════════════════════════════════════════════════════════════════

@app.get("/api/translate/mode")
async def get_mode():
    return {
        "mode":    translation_mode,
        "enabled": translation_mode != "disabled",
        "label":   TRANSLATION_MODE_LABELS.get(translation_mode, translation_mode),
    }


@app.post("/api/translate/mode")
async def set_mode(body: TranslationModeBody):
    global translation_mode
    valid_modes = tuple(TRANSLATION_MODE_LABELS.keys())
    if body.mode not in valid_modes:
        raise HTTPException(status_code=400, detail=f"Invalid mode. Must be one of: {valid_modes}")

    translation_mode = body.mode
    status_label = "Enabled" if body.mode != "disabled" else "Disabled"
    print(f"\n[TRANSLATION MODE]\nCurrent Mode : {body.mode.capitalize()}\nStatus       : {status_label}\n")

    append_translation_log(
        engine="System",
        original_text=f"[TRANSLATION MODE] Mode changed to: {body.mode}",
        translation=f"Current Mode: {body.mode.capitalize()} | Status: {status_label}",
        status="info",
    )
    return {"mode": translation_mode, "success": True}


# ══════════════════════════════════════════════════════════════════════════════
# Cookie Endpoints
# ══════════════════════════════════════════════════════════════════════════════

@app.get("/api/cookies/gemini/status")
async def gemini_cookie_status_endpoint():
    has_psid = bool(os.environ.get("GEMINI_PSID", ""))
    has_psidts = bool(os.environ.get("GEMINI_PSIDTS", ""))
    status = "valid" if client_ready else ("invalid" if not has_psid else "error")
    print(
        f"\n[COOKIE INFO]\n"
        f"Provider      : Gemini AI\n"
        f"Status        : {'Active' if client_ready else 'Inactive'}\n"
        f"Expiration    : {'Valid' if client_ready else 'Unknown'}\n"
        f"Last Check    : {'Success' if client_ready else 'Failed'}\n"
    )
    return {
        "hasCookies": has_psid,
        "hasPSID":    has_psid,
        "hasPSIDTS":  has_psidts,
        "isReady":    client_ready,
        "error":      client_error,
        "status":     status,
    }


@app.post("/api/cookies/gemini/validate")
async def validate_gemini_cookies():
    """Test Gemini connection by sending a lightweight ping message."""
    if not client_ready:
        msg = client_error or "Gemini client not initialized"
        append_translation_log(
            engine="Gemini AI",
            original_text="[COOKIE STATUS] Validation attempt",
            translation=f"Status: Invalid | Error: {msg}",
            status="error",
            error_message=msg,
        )
        return {"valid": False, "error": msg, "status": "invalid"}

    try:
        import time as _time
        t0 = _time.time()
        chat = gemini_client.start_chat()
        await chat.send_message("ping")
        elapsed = int((_time.time() - t0) * 1000)

        print(f"\n[COOKIE STATUS]\nProvider   : Gemini AI\nStatus     : Valid\nLatency    : {elapsed}ms\n")
        append_translation_log(
            engine="Gemini AI",
            original_text="[COOKIE STATUS] Validation successful",
            translation=f"Status: Valid | Latency: {elapsed}ms",
            response_time_ms=elapsed,
            status="success",
        )
        return {"valid": True, "status": "valid", "message": "✅ اتصال Gemini AI ناجح", "latencyMs": elapsed}

    except Exception as e:
        err = str(e)
        expired = any(kw in err.lower() for kw in ("expired", "unauthenticated", "cookie"))
        status_label = "expired" if expired else "invalid"
        append_translation_log(
            engine="Gemini AI",
            original_text="[COOKIE STATUS] Validation failed",
            translation=f"Status: {'Expired' if expired else 'Invalid'} | Connection: Failed",
            status="error",
            error_message=err,
        )
        return {"valid": False, "error": err, "status": status_label, "expired": expired}


@app.post("/api/cookies/parse")
async def parse_cookies(body: CookieParseInput):
    global gemini_client, client_ready, client_error, cookie_last_validated, cookie_expiry_warned

    cookies, psid, psidts, psidcc = parse_netscape_cookies(body.cookieFile)
    if not psid:
        raise HTTPException(status_code=400, detail="Could not find __Secure-1PSID cookie in the provided file")

    # ── Auto-save to persistent file & reinitialize client ──────────────────
    save_data = {"psid": psid.strip(), "psidts": (psidts or "").strip()}
    try:
        GEMINI_COOKIES_PATH.write_text(json.dumps(save_data))
        os.environ["GEMINI_PSID"] = save_data["psid"]
        if save_data["psidts"]:
            os.environ["GEMINI_PSIDTS"] = save_data["psidts"]
        # Await init so client is ready before the response is returned
        client_ready = False
        client_error = None
        cookie_expiry_warned = False
        cookie_last_validated = None
        await init_gemini()
        saved = True
        print(
            f"\n[COOKIE INFO]\n"
            f"Provider      : Gemini AI\n"
            f"Status        : {'Active' if client_ready else 'Failed'}\n"
            f"Shared Mode   : Enabled\n"
            f"Project Sync  : Enabled\n"
            f"PSIDTS        : {'yes' if save_data['psidts'] else 'no'}\n"
            f"Init Result   : {'Success' if client_ready else client_error}\n"
        )
    except Exception as e:
        saved = False
        print(f"[COOKIE] Failed to auto-save cookies: {e}")

    # ── Save to history ──────────────────────────────────────────────────────
    if saved:
        try:
            save_to_cookie_history(psid, psidts)
        except Exception as e:
            print(f"[COOKIE] Failed to save cookie history: {e}")

    return {
        "psid": psid,
        "psidts": psidts,
        "psidcc": psidcc,
        "allCookies": cookies,
        "saved": saved,
    }


# ══════════════════════════════════════════════════════════════════════════════
# Cookie History Endpoints
# ══════════════════════════════════════════════════════════════════════════════

@app.get("/api/cookies/history")
async def get_cookie_history():
    """Return the list of previously saved cookies (masked)."""
    return load_cookie_history()


@app.delete("/api/cookies/history/{entry_id}")
async def delete_cookie_history_entry(entry_id: str):
    """Remove a single entry from the cookie history by its id."""
    history = load_cookie_history()
    new_history = [e for e in history if e.get("id") != entry_id]
    if len(new_history) == len(history):
        raise HTTPException(status_code=404, detail="Entry not found")
    COOKIE_HISTORY_PATH.write_text(json.dumps(new_history))
    return {"success": True}


@app.delete("/api/cookies/history")
async def clear_cookie_history():
    """Clear all cookie history entries."""
    COOKIE_HISTORY_PATH.write_text(json.dumps([]))
    return {"success": True}


# ══════════════════════════════════════════════════════════════════════════════
# Shared Gemini Cookie Endpoints (apply to all projects in one step)
# ══════════════════════════════════════════════════════════════════════════════

class SharedCookieBody(BaseModel):
    psid: str
    psidts: Optional[str] = None


@app.post("/api/cookies/gemini/set")
async def set_shared_gemini_cookie(body: SharedCookieBody):
    """Save Gemini cookies to shared file + env, then re-init client."""
    global gemini_client, client_ready, client_error, cookie_last_validated, cookie_expiry_warned

    if not body.psid.strip():
        raise HTTPException(status_code=400, detail="PSID is required")

    # Persist to shared file
    data = {"psid": body.psid.strip(), "psidts": (body.psidts or "").strip()}
    GEMINI_COOKIES_PATH.write_text(json.dumps(data))

    # Apply to environment (current process)
    os.environ["GEMINI_PSID"] = data["psid"]
    if data["psidts"]:
        os.environ["GEMINI_PSIDTS"] = data["psidts"]

    # Re-initialize client
    client_ready = False
    client_error = None
    cookie_expiry_warned = False
    await init_gemini()

    now = datetime.now().isoformat()
    if client_ready:
        cookie_last_validated = now
        status = "valid"
        msg = "✅ تم حفظ Gemini Cookies وتطبيقها على جميع الأجزاء"
        append_translation_log(
            engine="System",
            original_text="[COOKIE STATUS] Shared cookie applied",
            translation=f"Provider: Gemini AI | Status: Valid | Connection: Successful | Shared: Enabled",
            status="info",
        )
        print(f"\n[COOKIE STATUS]\nProvider   : Gemini AI\nStatus     : Valid\nConnection : Successful\nShared Mode: Enabled\n")
    else:
        status = "invalid"
        msg = f"❌ فشل الاتصال: {client_error}"
        append_translation_log(
            engine="System",
            original_text="[COOKIE STATUS] Shared cookie failed",
            translation=f"Provider: Gemini AI | Status: Invalid | Connection: Failed",
            status="error",
            error_message=client_error,
        )
        print(f"\n[COOKIE STATUS]\nProvider   : Gemini AI\nStatus     : Invalid\nConnection : Failed\n")

    return {"success": client_ready, "status": status, "message": msg, "sharedMode": True}


@app.get("/api/cookies/gemini/shared")
async def get_shared_cookie_info():
    """Return current shared cookie file status."""
    has_file = GEMINI_COOKIES_PATH.exists()
    data = {}
    if has_file:
        try:
            data = json.loads(GEMINI_COOKIES_PATH.read_text())
        except Exception:
            pass

    status_label = "Active" if client_ready else ("Expired" if cookie_expiry_warned else "Inactive")
    print(
        f"\n[COOKIE INFO]\n"
        f"Provider      : Gemini AI\n"
        f"Status        : {status_label}\n"
        f"Shared Mode   : Enabled\n"
        f"Project Sync  : Enabled\n"
        f"Expiration    : {'Valid' if client_ready else 'Failed'}\n"
        f"Last Check    : {cookie_last_validated or 'Never'}\n"
    )
    return {
        "hasSharedCookie": has_file and bool(data.get("psid")),
        "isReady": client_ready,
        "status": status_label,
        "sharedMode": True,
        "projectSync": True,
        "lastValidated": cookie_last_validated,
        "expiry": "Valid" if client_ready else "Failed",
        "expired": cookie_expiry_warned,
    }


@app.post("/api/cookies/gemini/check-expiry")
async def check_cookie_expiry():
    """Periodic check: detect if cookie has expired."""
    global cookie_expiry_warned
    if not client_ready:
        if not cookie_expiry_warned:
            cookie_expiry_warned = True
            append_translation_log(
                engine="System",
                original_text="[COOKIE WARNING] Gemini Cookie Expired",
                translation="Please Add A New Cookie | All new requests disabled",
                status="error",
            )
            print("\n[COOKIE WARNING]\nGemini Cookie Expired\nPlease Add A New Cookie\n")
        return {"expired": True, "warned": cookie_expiry_warned}
    return {"expired": False, "warned": False}


# ══════════════════════════════════════════════════════════════════════════════
# Video Translation Endpoints
# ══════════════════════════════════════════════════════════════════════════════

@app.get("/api/translate/models")
async def get_tts_models():
    return {"voices": EDGE_TTS_VOICES}


@app.get("/api/translate/cookies/status")
async def yt_cookies_status():
    return {"hasCookies": YTCOOKIES_PATH.exists()}


@app.post("/api/translate/cookies")
async def save_yt_cookies(body: SaveCookiesBody):
    content = body.cookies.strip()
    if len(content) < 10:
        raise HTTPException(status_code=400, detail="يرجى تقديم محتوى الكوكيز")
    try:
        YTCOOKIES_PATH.write_text(content)
        return {"success": True, "message": "تم حفظ كوكيز يوتيوب بنجاح ✅"}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.delete("/api/translate/cookies")
async def delete_yt_cookies():
    if YTCOOKIES_PATH.exists():
        YTCOOKIES_PATH.unlink()
    return {"success": True, "message": "تم حذف الكوكيز"}


@app.get("/api/translate/info")
async def get_video_info(url: str):
    cookies_args = ["--cookies", str(YTCOOKIES_PATH)] if YTCOOKIES_PATH.exists() else []
    try:
        proc = await asyncio.create_subprocess_exec(
            YTDLP_BIN, *cookies_args, "--no-download", "--print", "title", url,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=15)
        title = stdout.decode().strip()
        return {"title": title or None}
    except Exception:
        return {"title": None}


@app.post("/api/translate/process")
async def process_video(body: ProcessVideoBody, background_tasks: BackgroundTasks):
    if not client_ready:
        raise HTTPException(status_code=503, detail="Gemini AI غير جاهز. تأكد من إعداد GEMINI_PSID.")

    job_id = str(uuid.uuid4())
    translation_jobs[job_id] = {
        "jobId":           job_id,
        "status":          "pending",
        "progress":        "في الانتظار...",
        "transcript":      None,
        "translation":     None,
        "error":           None,
        "startTime":       body.startTime,
        "createdAt":       datetime.now().isoformat(),
        "suggestedRate":   None,
        "audioDurationSec": None,
        "sentences":       None,
    }
    background_tasks.add_task(
        process_video_segment,
        job_id,
        body.videoUrl,
        body.startTime,
        body.voice,
        body.sourceLanguage,
        body.customPrompt,
    )
    return {"jobId": job_id, "status": "pending", "message": "بدأت المعالجة"}


@app.get("/api/translate/status/{job_id}")
async def get_job_status(job_id: str):
    job = translation_jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="المهمة غير موجودة")
    return {
        "jobId":            job["jobId"],
        "status":           job["status"],
        "progress":         job["progress"],
        "audioUrl":         None,
        "transcript":       job.get("transcript"),
        "translation":      job.get("translation"),
        "error":            job.get("error"),
        "startTime":        job.get("startTime"),
        "suggestedRate":    job.get("suggestedRate"),
        "audioDurationSec": job.get("audioDurationSec"),
        "sentences":        job.get("sentences"),
    }


@app.get("/api/translate/sentence-audio/{job_id}/{idx}")
async def get_sentence_audio(job_id: str, idx: int):
    audio_path = sentence_audio_map.get(job_id, {}).get(idx)
    if not audio_path or not os.path.exists(audio_path):
        raise HTTPException(status_code=404, detail="الصوت غير متوفر بعد")
    return FileResponse(
        audio_path,
        media_type="audio/mpeg",
        headers={"Cache-Control": "public, max-age=3600"},
    )


# ══════════════════════════════════════════════════════════════════════════════
# AI Agent Endpoint (Translator Assistant Panel)
# ══════════════════════════════════════════════════════════════════════════════

@app.post("/api/agent/chat")
async def agent_chat(body: AgentChatBody):
    if not client_ready:
        raise HTTPException(status_code=503, detail="Gemini AI غير جاهز")

    session_id = body.sessionId or str(uuid.uuid4())

    context_note = ""
    if body.context:
        if body.context.get("videoTitle"):
            context_note += f"\nعنوان الفيديو الحالي: {body.context['videoTitle']}"
        if body.context.get("currentSentence"):
            context_note += f"\nالجملة الحالية في الفيديو: {body.context['currentSentence']}"

    try:
        if session_id not in agent_sessions:
            system_msg = (
                f"أنت مساعد ذكاء اصطناعي متخصص في مساعدة المستخدمين أثناء مشاهدة الفيديوهات المترجمة.\n"
                f"تساعد في:\n"
                f"- شرح معاني الكلمات والجمل\n"
                f"- تفسير السياق الثقافي\n"
                f"- الإجابة على أسئلة حول محتوى الفيديو\n"
                f"- تصحيح وتحسين الترجمات\n"
                f"{context_note}\n"
                f"أجب بشكل مختصر وواضح باللغة العربية."
            )
            chat_obj = gemini_client.start_chat()
            agent_sessions[session_id] = {"chat_obj": chat_obj}
            full_message = system_msg + "\n\nسؤال المستخدم: " + body.message
        else:
            chat_obj = agent_sessions[session_id]["chat_obj"]
            full_message = body.message

        response = await chat_obj.send_message(full_message)
        reply_text = response.text if hasattr(response, "text") else str(response)
        return {"reply": reply_text, "sessionId": session_id}

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ══════════════════════════════════════════════════════════════════════════════
# Monitor Endpoints
# ══════════════════════════════════════════════════════════════════════════════

@app.get("/api/monitor/logs")
async def get_monitor_logs():
    return {"logs": list(reversed(translation_logs[-100:]))}


@app.delete("/api/monitor/logs")
async def clear_monitor_logs():
    translation_logs.clear()
    return {"success": True}


# ══════════════════════════════════════════════════════════════════════════════
# Server Entry Point
# ══════════════════════════════════════════════════════════════════════════════

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    uvicorn.run(app, host="0.0.0.0", port=port)
