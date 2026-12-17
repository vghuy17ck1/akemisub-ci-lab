# Test streams

`hls/` and `dash/` are 4 seconds of a 320x180 test pattern at 24 fps in VP9, two 2 second segments each, about 60 KB in all. The video host tests play them with hls.js and dash.js over Media Source Extensions. VP9 is used because the Playwright browsers cannot decode H.264.

Both carry the same cues as the ASS script of the tests, as a WebVTT sidecar (`subs.vtt`): "Sync" from 0.5 to 1.0 s, 1.5 to 2.0 s and 2.5 to 3.0 s. HLS lists it as a subtitle rendition (`subs.m3u8`, language `ja`). DASH has it as a `text/vtt` adaptation set (`ja`) and as a TTML adaptation set (`subs.ttml`, `en`), which dash.js draws in its own layer.

Made by `make-streams.sh`, with these ffmpeg commands (the script patches the playlists and the manifest):

```
ffmpeg -f lavfi -i testsrc2=s=320x180:r=24:d=4 -c:v libvpx-vp9 -b:v 60k -g 24 -keyint_min 24 -an \
  -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_type fmp4 \
  -hls_fmp4_init_filename init.mp4 -hls_segment_filename 'seg%d.m4s' video.m3u8

ffmpeg -f lavfi -i testsrc2=s=320x180:r=24:d=4 -c:v libvpx-vp9 -b:v 60k -g 24 -keyint_min 24 -an \
  -f dash -seg_duration 2 -use_template 1 -use_timeline 1 \
  -init_seg_name 'init-$RepresentationID$.webm' \
  -media_seg_name 'chunk-$RepresentationID$-$Number%05d$.webm' \
  -adaptation_sets 'id=0,streams=v' video.mpd
```
