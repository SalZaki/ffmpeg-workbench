# Audio: extract, convert, replace, mix, normalize

## Extract from video

```bash
# Lossless when the container just wraps the codec you want (check ffprobe: aac in mp4?):
ffmpeg -i "in.mp4" -vn -c:a copy "audio.m4a"

# To MP3 (VBR ~190kbps):
ffmpeg -i "in.mp4" -vn -c:a libmp3lame -q:a 2 "audio.mp3"

# To WAV (editing/transcription):
ffmpeg -i "in.mp4" -vn -c:a pcm_s16le -ar 44100 -ac 2 "audio.wav"

# Whisper-friendly (16kHz mono):
ffmpeg -i "in.mp4" -vn -c:a pcm_s16le -ar 16000 -ac 1 "speech.wav"
```

Prefer `-c:a copy` extraction when the source codec already matches the request — instant and lossless.

## Convert between audio formats

```bash
ffmpeg -i "in.wav" -c:a aac -b:a 192k "out.m4a"
ffmpeg -i "in.wav" -c:a libopus -b:a 128k "out.opus"
```

## Replace / add / mix audio on a video

```bash
# REPLACE the soundtrack entirely:
ffmpeg -i "video.mp4" -i "music.mp3" -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -shortest "out.mp4"

# MIX music under existing audio (music at 30%):
ffmpeg -i "video.mp4" -i "music.mp3" \
  -filter_complex "[1:a]volume=0.3[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=2[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac "out.mp4"

# ADD audio to a silent video:
ffmpeg -i "silent.mp4" -i "music.mp3" -map 0:v -map 1:a -c:v copy -c:a aac -shortest "out.mp4"

# Remove audio:
ffmpeg -i "in.mp4" -an -c:v copy "muted.mp4"
```

`-shortest` stops at the shorter input — mention this to the user if music is shorter than the video (video gets cut) and offer `apad` or looping (`-stream_loop -1` before the music `-i`) instead.

## Loudness normalization (EBU R128)

```bash
# Good default for spoken content / platform upload:
ffmpeg -i "in.mp4" -c:v copy -af "loudnorm=I=-16:TP=-1.5:LRA=11" -c:a aac -b:a 192k "out.mp4"
```

Single-pass loudnorm is fine for most uses; offer the two-pass (measure then apply) variant only when the user needs broadcast precision.
