# School Intro Video Merger (BoardPrep 360 Studio)

Web application to prepend a selected school's intro video in front of an uploaded video and export the combined MP4 at the uploaded video's original quality.

## Features

- **Multi-School Intro Selector**: Automatically scans subfolders inside `intros/` for each school's intro video (supports 10+ schools, search, live folder refresh, and adding new schools from the UI).
- **Same-Quality Merge Pipeline**:
  - **Lossless Stream Copy** (default for compatible H.264 + AAC uploads): Adapts only the intro clip to match your uploaded video's resolution, frame rate, profile, and audio sample rate, then remuxes your uploaded video without re-encoding.
  - **Visually Lossless Fallback (`filter_complex`, CRF 14)**: Handles other codecs, aspect ratios, frame rates, or videos without audio while preserving original resolution and frame rate.
- **Range-Enabled Video Previews & Direct Download**: Preview each school's intro, your uploaded video, and the merged result directly in the browser before downloading.

## Requirements

- **Node.js** (v18+ recommended)
- **FFmpeg & ffprobe** installed and available on `PATH`

## Quick Start

1. Place each school's intro video inside its folder under `intros/` (or upload/update it directly from the web UI).
2. Start the server:
   - Double-click `start.bat`, **or**
   - Run:
     ```bash
     node server.js
     ```
3. Open **http://localhost:3000** in your browser.
