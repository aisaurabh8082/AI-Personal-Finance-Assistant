$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice.SelectVoice('Microsoft Hazel Desktop')
$format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(22050,16,1)
$lines = @(Get-Content 'narration.txt' | Where-Object { $_ })
$track = [byte[]]::new(735 * 44100)
try {
  for ($i=0; $i -lt $lines.Count; $i++) {
    $stamp,$words = $lines[$i] -split ' ',2
    $start = [int]$stamp
    $next = if ($i+1 -lt $lines.Count) { [int]($lines[$i+1].Split(' ')[0]) } else {735}
    for ($rate=0; $rate -le 3; $rate++) {
      $audio = [IO.MemoryStream]::new()
      $voice.Rate = $rate
      $voice.SetOutputToAudioStream($audio,$format)
      $voice.Speak($words)
      $voice.SetOutputToNull()
      $clip = $audio.ToArray()
      $audio.Dispose()
      if ($clip.Length -lt 10000) { throw "Missing speech at $stamp" }
      if ($clip.Length -le ($next-$start-0.35)*44100) { break }
    }
    if ($rate -gt 3) { throw "Shorten cue at $stamp" }
    $clip.CopyTo($track,$start*44100)
  }
} finally { $voice.Dispose() }
[IO.File]::WriteAllBytes("$PSScriptRoot\work\voice.pcm",$track)
$ff = if ($env:FFMPEG_PATH) {$env:FFMPEG_PATH} else {'.\node_modules\@ffmpeg-installer\win32-x64\ffmpeg.exe'}
$base = 'videos/ai-personal-finance-assistant-demo'
& $ff -v error -y -i "$base.mp4" -f s16le -ar 22050 -ac 1 -i work/voice.pcm -map 0:v:0 -map 1:a:0 -map_chapters 0 -c:v copy -af 'highpass=f=75,loudnorm=I=-16:TP=-2:LRA=8' -ar 44100 -c:a aac -b:a 128k -movflags +faststart "$base-voiced.mp4"
if ($LASTEXITCODE) { throw 'Encoding failed' }
& $ff -v error -xerror -i "$base-voiced.mp4" -max_muxing_queue_size 8192 -f null -
if ($LASTEXITCODE) { throw 'Playback check failed' }
Write-Output "Verified $($lines.Count) cues in $base-voiced.mp4"
