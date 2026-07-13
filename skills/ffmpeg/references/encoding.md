# Encoding, conversion and compression

## Codec selection (decide from probe_env output)

| Goal | Video codec | Audio codec | Notes |
| --- | --- | --- | --- |
| Maximum compatibility | libx264 + `-pix_fmt yuv420p` | aac | Plays everywhere. Default choice. |
| Better compression, modern devices | libx265 (`-tag:v hvc1` for Apple playback) | aac | ~30–50% smaller than H.264 at same quality; slower. |
| Best compression, web-first | libsvtav1 (preferred) or libaom-av1 | libopus | AV1. Use svt-av1 if probed available — libaom is very slow. |
| Web/WebM | libvpx-vp9 (`-b:v 0` with `-crf`) | libopus | |

## Universal conversion (any → MP4)

```bash
ffmpeg -i "input.mov" -c:v libx264 -preset medium -crf 23 -pix_fmt yuv420p \
  -c:a aac -b:a 128k -movflags +faststart "output.mp4"
```

No `-strict experimental` — that flag has been unnecessary for AAC since ffmpeg 3.0.

If the source video codec is already the target (e.g. H.264 in a MOV → MP4), remux instead of re-encoding:

```bash
ffmpeg -i "input.mov" -c copy -movflags +faststart "output.mp4"
```

## Quality: CRF cheat-sheet

Lower = better quality, bigger file.

| Encoder | Visually lossless | Good default | Small file |
| --- | --- | --- | --- |
| libx264 | 18 | 23 | 28 |
| libx265 | 20 | 26 | 30 |
| libsvtav1 | 25 | 32 | 40 |
| libvpx-vp9 | 24 | 31 | 36 |

CRF scales are **not comparable across encoders** — x265 CRF 26 ≈ x264 CRF 23.

`-preset` trades encode time for compression efficiency (not quality): ultrafast … veryslow. `medium` default; `slow` when file size matters and time doesn't.

## Compress to a target size

For "get this under N MB", compute bitrate rather than guessing CRF. Budget for
**~93% of the limit** — container muxing overhead and VBV slack routinely push the
real file a few percent over the computed bitrate, and a job that lands at 25.6 MB
fails its own 25 MB check:

video_kbps ≈ (target_MB × 0.93 × 8192 / duration_s) − audio_kbps. Then two-pass:

```bash
# Keep the pass-log out of the working dir and clean it up (no ffmpeg2pass-*.log turds).
LOG="$(mktemp -u)"
ffmpeg -y -i "in.mp4" -c:v libx264 -b:v 1800k -pass 1 -passlogfile "$LOG" -an -f null /dev/null
ffmpeg -i "in.mp4" -c:v libx264 -b:v 1800k -pass 2 -passlogfile "$LOG" -c:a aac -b:a 128k -movflags +faststart "out.mp4"
rm -f "$LOG"*.log "$LOG"*.log.mbtree
```

(`NUL` instead of `/dev/null` on Windows; there `-passlogfile` still applies, delete
`<LOG>-0.log*` after.) Verify with `--max-size-mb` — if it still overshoots, drop the
0.93 factor to 0.90 and re-run.

## Resize

```bash
# Height-driven, width auto (EVEN — always -2, never -1, for x264/x265)
ffmpeg -i "in.mp4" -vf "scale=-2:720" -c:v libx264 -crf 23 -pix_fmt yuv420p -c:a copy "out_720p.mp4"

# Fit inside a box with letterbox padding
ffmpeg -i "in.mp4" -vf "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2" \
  -c:v libx264 -crf 23 -pix_fmt yuv420p -c:a copy "out.mp4"

# Never upscale accidentally: check input height via ffprobe first;
# add :force_divisible_by=2 on pad targets if using odd custom sizes.
```

Sources from phones may carry rotation metadata — ffmpeg ≥ 5 auto-applies it on re-encode. Check `side_data` rotation in ffprobe when output orientation looks wrong.

## Hardware acceleration

Offer when probed available AND the job is a long re-encode where speed matters. Be explicit with the user: hardware encoders are much faster but produce larger files at equal quality than libx264/libx265. Not for archival/quality-critical work.

```bash
# macOS VideoToolbox
ffmpeg -i "in.mp4" -c:v h264_videotoolbox -b:v 5000k -c:a aac "out.mp4"
# NVIDIA NVENC
ffmpeg -i "in.mp4" -c:v h264_nvenc -preset p5 -cq 23 -c:a aac "out.mp4"
# Intel QSV
ffmpeg -i "in.mp4" -c:v h264_qsv -global_quality 23 -c:a aac "out.mp4"
```

Hardware encoders use bitrate/CQ knobs, not CRF — the tables above don't apply.
