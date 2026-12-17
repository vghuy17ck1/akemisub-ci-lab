# Test video

`playback-320x180.webm` is a 4 second VP8 test pattern with no audio, made with:

```
ffmpeg -f lavfi -i testsrc2=s=320x180:r=24:d=4 -c:v libvpx -b:v 60k -g 12 -an playback-320x180.webm
```

The engine playback test uses it for play, seek and pause. The picture does not matter, only the clock.

`playback-23976-320x180.webm` is the same pattern at 23.976 fps, whose frame times are not whole milliseconds, made with:

```
ffmpeg -f lavfi -i testsrc2=s=320x180:r=24000/1001:d=4 -c:v libvpx -b:v 60k -g 12 -an playback-23976-320x180.webm
```

The draw-ahead test uses it.

Each video has an H.264 copy with the same frames and timing, for browsers that cannot play WebM (the tests pick it by `canPlayType`):
```
ffmpeg -f lavfi -i testsrc2=s=320x180:r=24:d=4 -c:v libx264 -profile:v baseline -pix_fmt yuv420p -g 12 -bf 0 -movflags +faststart -an playback-320x180.mp4
ffmpeg -f lavfi -i testsrc2=s=320x180:r=24000/1001:d=4 -c:v libx264 -profile:v baseline -pix_fmt yuv420p -g 12 -bf 0 -movflags +faststart -an playback-23976-320x180.mp4
```
