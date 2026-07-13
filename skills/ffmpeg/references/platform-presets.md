# Platform packaging

> **Freshness rule.** Platform limits (max duration, size, aspect ratios) change
> without notice. The encoding parameters below are stable; the *limits* were
> last verified **2026-07**. If a duration/size limit is decision-critical for
> the user's upload, verify the current limit with a web search before trimming
> their content, and never silently truncate — ask before cutting anything.

Common base for every social upload: H.264 + AAC, `yuv420p`, `+faststart`.

## YouTube (quality-first — YouTube re-encodes everything)

```bash
ffmpeg -i "in.mp4" -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p \
  -c:a aac -b:a 192k -ar 48000 -movflags +faststart "youtube.mp4"
```

## Vertical 9:16 (Instagram Reels/Stories, TikTok, YouTube Shorts)

```bash
ffmpeg -i "in.mp4" \
  -vf "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2" \
  -c:v libx264 -preset medium -crf 23 -pix_fmt yuv420p \
  -c:a aac -b:a 128k -movflags +faststart "vertical.mp4"
```

For landscape sources, padding produces large black bars — offer a center-crop
alternative (`crop=ih*9/16:ih`) and let the user choose pad vs crop.

## X / Twitter (16:9, keep under platform bitrate ceiling)

```bash
ffmpeg -i "in.mp4" -vf "scale=1280:-2" \
  -c:v libx264 -preset medium -crf 23 -maxrate 5000k -bufsize 10000k -pix_fmt yuv420p \
  -c:a aac -b:a 128k -movflags +faststart "x.mp4"
```

## Messaging (WhatsApp/Telegram/email — size-driven)

Use the target-size two-pass method in `encoding.md` with the user's limit
(e.g. `--max-size-mb 16`), 720p max, and verify with `--max-size-mb`.

## Verification for platform jobs

Always verify aspect/dimensions and (when a limit applies) duration and size:

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/ffmpeg/scripts/verify_output.mjs" vertical.mp4 \
  --expect-width 1080 --expect-height 1920 --expect-vcodec h264
```
