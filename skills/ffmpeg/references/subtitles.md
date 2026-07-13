# Subtitles

Three distinct operations — confirm which one the user wants:
**burn-in** (pixels, permanent, works everywhere), **soft subs** (toggleable track, needs player support), **extract** (pull an existing track out).

## Burn-in (hardcode)

```bash
ffmpeg -i "in.mp4" -vf "subtitles=subs.srt" -c:v libx264 -crf 20 -c:a copy "out.mp4"

# Styled (ASS-style overrides on an SRT):
ffmpeg -i "in.mp4" \
  -vf "subtitles=subs.srt:force_style='FontName=Arial,FontSize=24,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=2'" \
  -c:v libx264 -crf 20 -c:a copy "out.mp4"
```

Gotcha: the `subtitles` filter parses its argument specially — a path containing `:`, `'` or `\` (Windows drive letters!) must be escaped, e.g. `subtitles='C\:\\path\\subs.srt'`. Prefer running from the file's directory with a bare filename.

## Soft subtitles (embedded track)

```bash
# MP4 container → mov_text codec:
ffmpeg -i "in.mp4" -i "subs.srt" -map 0 -map 1 -c copy -c:s mov_text \
  -metadata:s:s:0 language=eng "out.mp4"

# MKV container → keep SRT as-is:
ffmpeg -i "in.mkv" -i "subs.srt" -map 0 -map 1 -c copy -metadata:s:s:0 language=eng "out.mkv"
```

## Extract

```bash
# List tracks first:
ffprobe -v error -select_streams s -show_entries stream=index,codec_name:stream_tags=language -of csv=p=0 "in.mkv"

# Extract first subtitle track to SRT:
ffmpeg -i "in.mkv" -map 0:s:0 "subs.srt"
```

Bitmap subtitle formats (dvd_subtitle, hdmv_pgs) cannot convert to SRT via ffmpeg alone — they're images, not text. Tell the user OCR tooling is needed and offer burn-in as the alternative.
