#!/usr/bin/env python3
"""
Whisper Speech-to-Text Pipeline
Transcribes an audio file and outputs JSON sentences to stdout.

Usage:
    python3 whisper_pipeline.py <audio_path> [model_size] [source_lang]

Arguments:
    audio_path   Path to the audio file (mp3, wav, etc.)
    model_size   Whisper model size: tiny | base | small | medium | large (default: small)
    source_lang  Language code (e.g. en, ar, ja) or "auto" for auto-detect (default: auto)

Output:
    JSON array of sentence objects on stdout:
    [{"start": 0.0, "end": 2.5, "text": "...", "language": "en", "confidence": -0.3}, ...]
"""

import json
import os
import sys


def transcribe(audio_path: str, model_size: str, source_lang: str) -> list:
    """Run Whisper transcription and return list of sentence dicts."""
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        sys.stderr.write("ERROR: faster-whisper is not installed. Run: pip install faster-whisper\n")
        return []

    compute_type = "int8" if model_size in ("small", "base", "tiny") else "float16"
    model = WhisperModel(model_size, device="cpu", compute_type=compute_type)

    language = None if source_lang == "auto" else source_lang
    segments, info = model.transcribe(audio_path, language=language, vad_filter=True)

    detected_lang = info.language if info else ""
    if detected_lang:
        sys.stderr.write(f"Detected language: {detected_lang}\n")

    sentences = []
    for seg in segments:
        text = seg.text.strip()
        if not text:
            continue
        confidence = round(seg.avg_logprob, 4) if hasattr(seg, "avg_logprob") else 0.0
        sentences.append({
            "start": round(seg.start, 3),
            "end": round(seg.end, 3),
            "text": text,
            "language": detected_lang,
            "confidence": confidence,
        })

    return sentences


def main() -> None:
    audio_path = sys.argv[1] if len(sys.argv) > 1 else ""
    model_size = sys.argv[2] if len(sys.argv) > 2 else "small"
    source_lang = sys.argv[3] if len(sys.argv) > 3 else "auto"

    if not audio_path or not os.path.exists(audio_path):
        print("[]", flush=True)
        return

    sentences = transcribe(audio_path, model_size, source_lang)
    print(json.dumps(sentences, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
