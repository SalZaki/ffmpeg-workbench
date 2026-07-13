# GIFs, thumbnails, frames, images↔video

## High-quality GIF (single pass, palette inline)

```bash
ffmpeg -ss 10 -t 5 -i "in.mp4" \
  -vf "fps=12,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4" \
  "out.gif"
```

Levers, in order of size impact: duration → fps (10–15 is plenty) → width (320–480 typical) → dither. GIF has no even-dimension constraint, so `-1` is fine here. Always warn that GIFs are enormous; for the web an MP4/WebM loop is ~10x smaller:

```bash
ffmpeg -ss 10 -t 5 -i "in.mp4" -an -c:v libx264 -crf 26 -vf "scale=480:-2" \
  -pix_fmt yuv420p -movflags +faststart "loop.mp4"
```

## Thumbnails / frame extraction

```bash
# One frame at a timestamp (fast seek):
ffmpeg -ss 00:00:05 -i "in.mp4" -frames:v 1 -q:v 2 "thumb.jpg"

# One frame every 10 seconds:
ffmpeg -i "in.mp4" -vf "fps=1/10" -q:v 2 "thumb_%04d.jpg"

# Scene-change keyframes (good "interesting" thumbnails):
# -fps_mode vfr is the modern spelling; -vsync vfr was deprecated in ffmpeg 5.1.
# Use -vsync vfr only if the probe reports a pre-5.1 build.
ffmpeg -i "in.mp4" -vf "select='gt(scene,0.35)'" -fps_mode vfr -q:v 2 "scene_%03d.jpg"

# Contact-sheet grid (5x4 tiles):
ffmpeg -i "in.mp4" -vf "select='not(mod(n,300))',scale=320:-1,tile=5x4" -frames:v 1 "sheet.jpg"
```

## Images → video

```bash
# Numbered sequence:
ffmpeg -framerate 30 -i "frame_%04d.png" -c:v libx264 -pix_fmt yuv420p -movflags +faststart "out.mp4"

# Glob (macOS/Linux; NOT available on Windows builds — fall back to numbered pattern):
ffmpeg -framerate 30 -pattern_type glob -i "*.jpg" -c:v libx264 -pix_fmt yuv420p "out.mp4"

# Single still → 5s clip (scale pad in case of odd dimensions):
ffmpeg -loop 1 -i "image.jpg" -t 5 -c:v libx264 -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -pix_fmt yuv420p "out.mp4"
```
