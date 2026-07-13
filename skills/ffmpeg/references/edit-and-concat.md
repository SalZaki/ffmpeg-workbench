# Trim, cut, concat, speed, rotate

## Trim

Two modes — pick deliberately:

```bash
# FAST, keyframe-accurate (cut may land up to a couple of seconds early):
ffmpeg -ss 00:01:00 -to 00:01:30 -i "in.mp4" -c copy "clip.mp4"

# FRAME-accurate (re-encodes):
ffmpeg -i "in.mp4" -ss 00:01:00 -to 00:01:30 -c:v libx264 -crf 18 -c:a aac "clip.mp4"
```

`-ss` *before* `-i` = fast seek; after `-i` = accurate decode-seek. `-t` is duration, `-to` is end timestamp. Ask the user whether frame accuracy matters when it's ambiguous (e.g. removing an intro: usually yes).

## Concatenate

Decision procedure — ffprobe **all** inputs first:

1. **Same codec, same resolution, same fps, MP4/MOV/MKV** → concat demuxer, no re-encode:

```bash
printf "file '%s'\n" "part1.mp4" "part2.mp4" "part3.mp4" > /tmp/concat_list.txt
ffmpeg -f concat -safe 0 -i /tmp/concat_list.txt -c copy "joined.mp4"
rm /tmp/concat_list.txt
```

Portable everywhere — never use `<(process substitution)`. Paths inside the list use single quotes; escape embedded `'` as `'\''`.

2. **MPEG-TS / MP3 / AAC raw streams** → concat protocol:

```bash
ffmpeg -i "concat:a.ts|b.ts|c.ts" -c copy "joined.ts"
```

3. **Mismatched codecs/resolutions/fps** → concat filter (re-encodes; normalise sizes first):

```bash
ffmpeg -i "a.mp4" -i "b.mp4" \
  -filter_complex "[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1[v0];[1:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1[v1];[v0][0:a][v1][1:a]concat=n=2:v=1:a=1[v][a]" \
  -map "[v]" -map "[a]" -c:v libx264 -crf 20 -c:a aac "joined.mp4"
```

If any input lacks audio, concat filter fails — add silent audio to that input first (`-f lavfi -i anullsrc=r=48000:cl=stereo` mapped with `-shortest`) or drop `:a=1` and all audio pads.

## Speed change (audio-correct)

```bash
# 2x — video PTS halved, audio tempo doubled:
ffmpeg -i "in.mp4" -filter_complex "[0:v]setpts=0.5*PTS[v];[0:a]atempo=2.0[a]" \
  -map "[v]" -map "[a]" -c:v libx264 -crf 20 -c:a aac "fast.mp4"

# 0.5x slow motion — audio tempo halved:
ffmpeg -i "in.mp4" -filter_complex "[0:v]setpts=2.0*PTS[v];[0:a]atempo=0.5[a]" \
  -map "[v]" -map "[a]" -c:v libx264 -crf 20 -c:a aac "slow.mp4"

# 4x — chain atempo (each instance limited to 0.5–100):
#   [0:a]atempo=2.0,atempo=2.0[a]   with setpts=0.25*PTS
```

If the source has no audio (check ffprobe), drop the audio chain and `-map "[a]"`.

## Rotate

```bash
ffmpeg -i "in.mp4" -vf "transpose=1" -c:v libx264 -crf 20 -c:a copy "rot90cw.mp4"   # 90° CW
ffmpeg -i "in.mp4" -vf "transpose=2" -c:a copy -c:v libx264 -crf 20 "rot90ccw.mp4"  # 90° CCW
ffmpeg -i "in.mp4" -vf "hflip"       -c:a copy -c:v libx264 -crf 20 "mirror.mp4"
# 180°: -vf "transpose=1,transpose=1"
# Metadata-only rotation (instant, player-dependent):
ffmpeg -i "in.mp4" -c copy -metadata:s:v:0 rotate=90 "out.mp4"
```
