import sys
from faster_whisper import WhisperModel

model = WhisperModel(sys.argv[2], device="cpu", compute_type="int8", local_files_only=True)
segments, info = model.transcribe(sys.argv[1], beam_size=3)
last_percent = -1
for segment in segments:
    text = segment.text.strip()
    if text:
        print(text)
    if info.duration > 0:
        percent = min(99, int(100 * segment.end / info.duration))
        if percent > last_percent:
            print(f"FATIO_ASR {percent}", file=sys.stderr, flush=True)
            last_percent = percent
