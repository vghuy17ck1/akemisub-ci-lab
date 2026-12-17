#!/usr/bin/env bash
# Makes the small HLS and DASH streams of the video host tests: 4 seconds of a 320x180 test
# pattern at 24 fps in VP9 (the Playwright browsers cannot decode H.264), two segments each, with
# WebVTT and TTML sidecars whose cues start and end on frames, like the ASS script of the tests.
# Run from anywhere: bash test-suite/fixtures/stream/make-streams.sh [ffmpeg]. The output is committed.
set -euo pipefail

ffmpeg_bin="${1:-ffmpeg}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source_args=(-f lavfi -i testsrc2=s=320x180:r=24:d=4 -c:v libvpx-vp9 -b:v 60k -g 24 -keyint_min 24 -an)

vtt='WEBVTT

00:00.500 --> 00:01.000
Sync

00:01.500 --> 00:02.000
Sync

00:02.500 --> 00:03.000
Sync
'

ttml='<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xml:lang="en">
  <body><div>
    <p begin="00:00:00.500" end="00:00:01.000">Sync</p>
    <p begin="00:00:01.500" end="00:00:02.000">Sync</p>
    <p begin="00:00:02.500" end="00:00:03.000">Sync</p>
  </div></body>
</tt>
'

make_hls() {
  local out="$here/hls"
  rm -rf "$out"
  mkdir -p "$out"
  (cd "$out" && "$ffmpeg_bin" -hide_banner -loglevel error -y "${source_args[@]}" \
    -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_type fmp4 \
    -hls_fmp4_init_filename init.mp4 -hls_segment_filename 'seg%d.m4s' \
    -master_pl_name video-only.m3u8 video.m3u8)
  rm -f "$out/video-only.m3u8"
  printf '%s' "$vtt" > "$out/subs.vtt"
  cat > "$out/subs.m3u8" <<'PLAYLIST'
#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:4
#EXT-X-MEDIA-SEQUENCE:0
#EXT-X-PLAYLIST-TYPE:VOD
#EXTINF:4.000,
subs.vtt
#EXT-X-ENDLIST
PLAYLIST
  cat > "$out/master.m3u8" <<'PLAYLIST'
#EXTM3U
#EXT-X-VERSION:7
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="Japanese",LANGUAGE="ja",DEFAULT=NO,AUTOSELECT=YES,URI="subs.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=84843,RESOLUTION=320x180,CODECS="vp09.00.11.08",SUBTITLES="subs"
video.m3u8
PLAYLIST
}

make_dash() {
  local out="$here/dash"
  rm -rf "$out"
  mkdir -p "$out"
  (cd "$out" && "$ffmpeg_bin" -hide_banner -loglevel error -y "${source_args[@]}" \
    -f dash -seg_duration 2 -use_template 1 -use_timeline 1 \
    -init_seg_name 'init-$RepresentationID$.webm' \
    -media_seg_name 'chunk-$RepresentationID$-$Number%05d$.webm' \
    -adaptation_sets 'id=0,streams=v' video.mpd)
  printf '%s' "$vtt" > "$out/subs.vtt"
  printf '%s' "$ttml" > "$out/subs.ttml"
  local sets
  sets='<AdaptationSet id="1" contentType="text" mimeType="text/vtt" lang="ja"><Representation id="vtt" bandwidth="1000"><BaseURL>subs.vtt</BaseURL></Representation></AdaptationSet>'
  sets="$sets"'<AdaptationSet id="2" contentType="text" mimeType="application/ttml+xml" lang="en"><Representation id="ttml" bandwidth="1000"><BaseURL>subs.ttml</BaseURL></Representation></AdaptationSet>'
  # the text sets go before the end of the period
  sed -i "s#</Period>#${sets}</Period>#" "$out/video.mpd"
  grep -q 'subs.ttml' "$out/video.mpd" || { echo 'the manifest has no </Period> to patch' >&2; exit 1; }
}

make_hls
make_dash
echo "streams written to $here"
