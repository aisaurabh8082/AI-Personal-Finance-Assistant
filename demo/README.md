# Record the Finance Assistant tour

Run from the repository root with the project's backend and frontend dependencies installed. Use Node 24, PostgreSQL command line tools (set PG_BIN to the bin directory if needed), Playwright Chromium from the frontend and FFmpeg with libx264 plus FFprobe. Leave ports 15000 and 15173 free. Run one demo at a time, separately from the browser test suite.

On Windows x64 these commands install the browser and local media tools if missing.

```powershell
npm.cmd --prefix frontend exec -- playwright install chromium
npm.cmd install --prefix demo --no-save --no-package-lock --ignore-scripts --no-audit @ffmpeg-installer/win32-x64@4.1.0 @ffprobe-installer/win32-x64@5.1.0
```

Alternatively put FFmpeg and FFprobe on PATH or set FFMPEG_PATH and FFPROBE_PATH to the executables.

```powershell
npm.cmd run demo:record -- --check
npm.cmd run demo:record
```

The first command rehearses without capturing video. The second records and checks `demo/videos/ai-personal-finance-assistant-demo.mp4`. Allow several GB for temporary frames. Each run reuses output paths. Keep the ignored work directory private. To repeat encoding after a complete capture, before starting another run, use `node demo/capture.mjs`.

## How the recording works

The test runner starts a disposable PostgreSQL cluster on loopback, checks its data directory and database, deploys migrations and builds the actual backend and frontend. It stops and removes its own cluster on exit. The demo checks the database and role again before registration and before inserting the one overdue fixture. The other entries use the UI. The two previous-month records cancel out. The current month and goal dates use Asia/Kolkata.

Playwright drives Chromium inside a fixed 1920 × 1080 presentation page. The outer page supplies captions, chapter headings and a cursor. Only the app viewport resizes. The demo masks contact and password fields and uses a new fictional account. Chromium screencast frames preserve browser interactions. The edit shortens idle gaps and extends reading time on selected frames. The video has no audio track. Preview buttons exercise the real sound controls.

The tour checks milestone counts, released savings, dashboard totals, visible records and saved preferences. See `work/totals.json` for the final figures. FFprobe verifies the dimensions, duration, codec and chapter order. FFmpeg decodes the complete output to check playback. See `work/verified.json` and `work/chapters.txt`. The roadmap lists planned work only.
