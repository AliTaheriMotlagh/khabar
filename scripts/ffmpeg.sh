#!/usr/bin/env bash
# Puts ffmpeg on the runner's PATH (films.yml, podcast.yml, youtube.yml): it's no longer on GitHub's runner image.
# apt was the only way, and on 2026-12-08 Ubuntu's mirror crawled until podcast.yml's 60-minute limit cancelled the run.
# Now: a static build from GitHub (BtbN/FFmpeg-Builds, release "latest": dated releases are deleted after a few weeks, so
# a pin would break), checked against that release's checksums.sha256; then apt, each try time-limited.
set -u
command -v ffmpeg >/dev/null && { ffmpeg -hide_banner -version | head -1; exit 0; }
base=https://github.com/BtbN/FFmpeg-Builds/releases/download/latest
name=ffmpeg-master-latest-linux64-gpl.tar.xz
dir=$(mktemp -d)
for i in 1 2 3; do
  if curl -fsSL --connect-timeout 20 --max-time 240 -o "$dir/$name" "$base/$name" &&
     curl -fsSL --connect-timeout 20 --max-time 60 -o "$dir/sums" "$base/checksums.sha256" &&
     (cd "$dir" && grep " $name\$" sums | sha256sum -c --status -) &&
     tar -xJf "$dir/$name" -C "$dir" &&
     sudo install -m 755 "$dir"/ffmpeg-*/bin/ffmpeg "$dir"/ffmpeg-*/bin/ffprobe /usr/local/bin/; then
    rm -rf "$dir"; ffmpeg -hide_banner -version | head -1; exit 0
  fi
  echo "static ffmpeg: try $i failed" >&2; sleep $((i * 10))
done
rm -rf "$dir"
for i in 1 2; do
  timeout 600 sudo apt-get update -q && timeout 900 sudo apt-get install -y -q --no-install-recommends ffmpeg &&
    { ffmpeg -hide_banner -version | head -1; exit 0; }
  sleep $((i * 15))
done
echo "::error::could not install ffmpeg" >&2
exit 1
