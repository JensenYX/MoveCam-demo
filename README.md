# MoveCam

Open `index.html` in a browser. The English review page runs from disk and uses local fonts, clips and reconstruction frames. It does not contact an analytics or inference service.

For a quick tour, select **Watch** on a leaderboard row, pause at **Frame 9**, then switch to **Side · 72°**. Drag the virtual camera below the player. In **Rank reversal**, compare Sol 6.2 and Opus 5.5 across five cameras. The two-camera section shows how to split 16 images between viewpoints.

**Video gallery** adds 36 scenes from all 13 sources, grouped into nine collections. Start with **Highlights** or use **Play all 36** to watch the full sequence. Select a clip to compare the input recording with two projections of one reconstruction. Pause and switch between Astra 6.3, Sol 6.2 and Opus 5.5 at the same instant. Try **In the hand** → **Mustard bottle** for two nearly identical Input scores that separate in the test view.

## Share a review copy

Run `python tools/package.py` with Python 3.9 or later. The script writes two files under `dist/`. Pass a directory as the first argument to choose another destination.

- `MoveCam.html` contains the full page, fonts and media. Download it and open it in a browser.
- `MoveCam-demo.zip` contains the site for a static web server. Extract it and serve the directory containing `index.html`. Keep `assets/` and `media/` beside that file.

Both versions use the same data. Share just the exported files for anonymous review.

## Playback and scores

- Each clip has a four-second playback timeline. The recordings are silent and cropped. Source sampling varies by scene and camera. Repeated frames preserve the available observations. The ten main examples show eight evaluated poses apiece.
- In the gallery, 28 dynamic scenes have eight measured poses and four BOP scenes have four. The four camera walks show a single static reconstruction projected along 16 input camera positions and from one fixed test camera. Use the previous and next frame controls to visit the measured instants. In a four-clip group the controls visit the union of the four timelines.
- The gallery reports **Input** for the recording camera, **This view** for the selected test camera, and **Moved** across all test cameras. Switching projections keeps the playback time. The gallery features selected examples. The leaderboard uses the full evaluation split.
- The red line follows the projected reference geometry, including occluded parts. The frame 9 orbit is a separate virtual view rendered at 181 angles. Its distances use the original camera pixel scale.
- The leaderboard pools scores over each model's scored scenes. Opening a model shows its sample count. The play link always selects that model in the exercise ball comparison. Replicated scores are averaged within each scene on the leaderboard. The player shows one run with its own clip score.
- The banana comparison shows each model’s score for the current camera alongside its Moved score pooled over all four withheld views. The box comparison uses a third camera for the two rendered panels.

## Rebuild and verify

The checked-in site assets are sufficient for playback and packaging. Rebuilding them uses the benchmark Python environment, the local evaluation data, and the two sibling projects `../MoveCam/ICMLpaper` and `../video2codeholleywoodbench`.

- `python tools/build.py` exports the tables, clips, meshes, reference contours and virtual views. Supply one or more keys to limit the export, for example `python tools/build.py board ball orbit`. Crops and privacy masks match the selected source sequences. Review them again if you change the input data.
- `python tools/gallery.py` builds the gallery separately. Scene choices, fixed crops and face masks are in `tools/gallery_picks.py`. Use `python tools/gallery.py laptop tennis` to rebuild selected scenes. The gallery exporter checks scores against the frozen evaluation and uses the original source recordings where available.
- `python tools/check.py` checks the manuscript tables, orbit values, gallery coverage, frame timelines and decoded media. It uses Pillow and imageio-ffmpeg.
- `CHROME=/path/to/chromium node tools/browser.cjs` exercises the page in desktop and mobile layouts. It requires puppeteer-core and a Chromium build with H.264 support. Pass an HTTP or file URL to test an export. File URLs are tested offline.

Font licences are in `assets/fonts/`.
