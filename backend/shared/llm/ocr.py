"""OCR for contracts that have no text layer: scanned or photographed PDFs, and contracts uploaded as images.

Gemini reads PDFs and images natively, so it transcribes the document. Groq is not used here (this account has no
vision model), and Render's free instance (0.1 CPU, 512 MB) has no room for a local OCR engine such as Tesseract.
"""

import asyncio
import logging
from typing import Protocol

from google import genai
from google.genai import types

from shared.config import settings

logger = logging.getLogger(__name__)

# A one-page scan took ~20 s in testing; multi-page scans take longer.
OCR_TIMEOUT_MS = 90_000
OCR_PROMPT = (
    "Transcribe all text in this document exactly as written, keeping headings, clause numbering and paragraph "
    "breaks. Output only the document's text, with no commentary. If there is no readable text, output nothing."
)


class OcrPort(Protocol):
    async def transcribe(self, data: bytes, mime_type: str) -> str: ...


class GeminiOcr:
    def __init__(self) -> None:
        self.client = genai.Client(
            api_key=settings.GEMINI_API_KEY, http_options=types.HttpOptions(timeout=OCR_TIMEOUT_MS)
        )
        self.model = settings.GEMINI_MODEL_FLASH
        self.fallback_model = settings.GEMINI_MODEL_FALLBACK

    async def transcribe(self, data: bytes, mime_type: str) -> str:
        # Same pattern as GeminiAdapter: when the main model is busy ("503 high demand"), rate-limited or slow,
        # the lighter model usually still answers; one short pause before the last try.
        attempts = [self.model, self.fallback_model, self.fallback_model]
        contents = [types.Part.from_bytes(data=data, mime_type=mime_type), OCR_PROMPT]
        last: Exception | None = None
        for n, model in enumerate(attempts):
            if n == len(attempts) - 1:
                await asyncio.sleep(2)
            try:
                response = await self.client.aio.models.generate_content(
                    model=model, contents=contents
                )
                return (response.text or "").strip()
            except Exception as e:  # noqa: BLE001 - any provider error: try the next model
                logger.warning("OCR attempt %d on %s failed: %s", n + 1, model, e)
                last = e
        assert last is not None
        raise last


def make_ocr() -> OcrPort | None:
    """Gemini OCR when a Gemini key is set; otherwise None (image-only contracts stay unscanned)."""
    return GeminiOcr() if settings.gemini_configured else None
