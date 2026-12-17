set -eu
function media_review_ffmpeg { ffmpeg -v error -nostdin -y "$@"; }
media_review_ffmpeg -f lavfi -i "testsrc=size=320x180:rate=25:duration=9:decimals=2" -f lavfi -i 'sine=frequency=600:sample_rate=48000:duration=9' -c:v libx264 -g 100 -sc_threshold 0 -pix_fmt yuv420p -c:a aac src.mp4
shasum -a 256 src.mp4
media_review_ffmpeg -i src.mp4 -ss 2 -t 5 -c copy copy.mp4
media_review_ffmpeg -i src.mp4 -vf 'trim=start=2:end=7,setpts=PTS-STARTPTS' -af 'atrim=start=2:end=7,asetpts=PTS-STARTPTS' -c:v libx264 -crf 0 -c:a aac cut.mp4
for f in src copy cut;do
echo "$f"
ffprobe -v error -show_entries stream=codec_name,start_time,duration,nb_frames:format=duration -of compact "$f.mp4"
media_review_ffmpeg -i "$f.mp4" -map 0:v -f framemd5 "$f.hash"
done
shasum -a 256 src.mp4
python3 - <<'PY'
def read(n):
 return [x.split()[-1] for x in open(n+'.hash') if x[0]!='#']
s=read('src')
for n in ['cut','copy']:
 a=read(n);print(n,len(a),s.index(a[0]),s.index(a[-1]),s[50:175]==a)
PY
