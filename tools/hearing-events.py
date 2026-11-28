"""Classify a bounded audio excerpt on CPU with Google's AudioSet YAMNet."""
import json
import io
from pathlib import Path
import subprocess
import sys
import zipfile
import wave


def classify(audio, model, ffmpeg, seconds=180, media=False):
    sys.path.insert(0, str(model.parent / "lib"))
    import numpy as np
    from ai_edge_litert.interpreter import Interpreter

    raw = subprocess.run(
        [ffmpeg, "-nostdin", "-loglevel", "error", "-protocol_whitelist", "pipe",
         "-i", "pipe:0", "-map", "0:a:0", "-t", str(seconds), "-ac", "1",
         "-ar", "16000", "-f", "f32le", "pipe:1"],
        input=audio, capture_output=True, check=True, timeout=6,
    ).stdout
    pcm = np.frombuffer(raw, dtype="<f4")
    with zipfile.ZipFile(model) as archive:
        names = archive.read("yamnet_label_list.txt").decode().splitlines()
    groups = {
        "哭声": ["Crying, sobbing", "Baby cry, infant cry", "Whimper"],
        "笑声": ["Laughter", "Giggle", "Snicker", "Belly laugh", "Chuckle, chortle"],
        "掌声": ["Applause", "Clapping"], "咳嗽": ["Cough"], "音乐": ["Music"],
    }
    if media:
        groups.update({"歌唱": ["Singing", "Choir", "Humming"], "说话": ["Speech"]})
    if media == 'song':
        groups.update({"钢琴声": ["Piano"], "吉他声": ["Guitar", "Acoustic guitar", "Electric guitar"],
                       "鼓声": ["Drum kit", "Drum", "Snare drum"]})
    indices = {k: [names.index(n) for n in v if n in names] for k, v in groups.items()}
    engine = Interpreter(model_path=str(model), num_threads=1)
    engine.allocate_tensors()
    inp, out = engine.get_input_details()[0], engine.get_output_details()[0]
    width = int(inp["shape"][-1])
    windows = []
    speech_peak = 0.0
    speech_index = names.index("Speech")
    for start in range(0, len(pcm), 7680):
        frame = pcm[start:start + width]
        if len(frame) < 1600:
            break
        engine.set_tensor(inp["index"], np.pad(frame, (0, width - len(frame))).reshape(inp["shape"]))
        engine.invoke()
        scores = engine.get_tensor(out["index"]).reshape(-1)
        speech_peak = max(speech_peak, float(scores[speech_index]))
        windows.append({k: float(max(scores[v])) for k, v in indices.items() if v})
    spans = []
    for i, scores in enumerate(windows):
        start = i * 0.48
        ambiguous = min(scores["哭声"], scores["笑声"]) >= .12 and max(scores["哭声"], scores["笑声"]) < 2.5 * min(scores["哭声"], scores["笑声"])
        detected = []
        for label, score in scores.items():
            if ambiguous and label in ("哭声", "笑声"):
                continue
            adjacent = max((windows[j][label] for j in (i-1, i+1) if 0 <= j < len(windows)), default=0)
            if score >= .45 or (score >= .12 and adjacent >= .12):
                detected.append(label)
        if ambiguous:
            detected.append("哭笑声难以区分")
        for label in detected:
            end = round(min(start + width / 16000, len(pcm) / 16000), 2)
            last = next((s for s in reversed(spans) if s["label"] == label), None)
            if last and last["end"] >= start:
                last["end"] = end
            else:
                spans.append({"kind":"event","label":label,"status":"candidate",
                              "source":"yamnet","start":round(start, 2),"end":end})
    # Nearby, contradictory vocalizations can be the same ambiguous sound.
    # Preserve that uncertainty instead of assigning it to the speaker.
    vocal = {"哭声", "笑声", "哭笑声难以区分"}
    merged = []
    for span in sorted((s for s in spans if s["label"] in vocal), key=lambda s:s["start"]):
        if merged and span["start"] <= merged[-1]["end"]:
            last = merged[-1]
            if span["label"] != last["label"]:
                last["label"] = "哭笑声难以区分"
            last["end"] = max(last["end"], span["end"])
        else:
            merged.append(span.copy())
    spans = sorted(merged + [s for s in spans if s["label"] not in vocal], key=lambda s:s["start"])
    # When there are many transitions, keep examples across the entire decoded interval.
    if len(spans) > 32:
        spans = [spans[round(i*(len(spans)-1)/31)] for i in range(32)]
    return {"labels":spans, "analyzedSeconds":len(pcm)/16000, "speechPeak":round(speech_peak,3)}


def music_events(path, model, ffmpeg, start):
    spans, windows = [], []
    with wave.open(str(path), 'rb') as track:
        rate, frames = track.getframerate(), track.getnframes()
        length = min(frames, rate*36 if frames <= rate*36 else rate*10)
        if not length:
            return {"windows": [], "candidates": []}
        positions = sorted({0, (frames-length)//2, frames-length})
        for pos in positions:
            track.setpos(pos)
            buffer = io.BytesIO()
            with wave.open(buffer, 'wb') as excerpt:
                excerpt.setparams(track.getparams())
                excerpt.writeframes(track.readframes(length))
            result = classify(buffer.getvalue(), model, ffmpeg, seconds=36, media='song')
            base = start + pos/rate
            windows.append({"start": round(base,2), "end": round(base+length/rate,2)})
            for row in result['labels']:
                spans.append({**row, "start": round(base+row["start"],2), "end": round(base+row["end"],2)})
    return {"windows": windows, "candidates": spans}


if __name__ == "__main__":
    result = classify(sys.stdin.buffer.read(), Path(sys.argv[1]), sys.argv[2])
    print(json.dumps(result))
