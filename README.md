# MoveCam

Open `index.html` in a browser. The English review page runs from disk and uses local fonts, clips and reconstruction frames. It does not contact an analytics or inference service.

The opening shot stops on benchmark frame 9. The virtual camera then orbits the frozen Qwen4 Max reconstruction, stopping at 90°. Drag horizontally to take over, or focus the orbit control and use Arrow keys, Home and End. Pause, replay and skip are available. Reduced motion and blocked autoplay start with a manual view.

For a quick tour, select a model on the compute chart or **Watch** on a leaderboard row. In **Camera shift**, choose **Frame 9** and **Move to 72°** to see a real second recording. The curve below it controls a separate virtual orbit for Astra 6 and Qwen4 Max.

The 64-clip wall opens 48 exact recording/reconstruction pairs and 16 recording-only previews. In **Video gallery**, use the filmstrip, **Four-up**, any of the 12 collections or **Play all 48**. Switch between Astra 6.3, Sol 6.2 and Opus 5.5 without changing the time. Try **In the hand** → **Mustard bottle** for two nearly identical Input scores that separate in the test view.

## Share a review copy

Run `python tools/package.py` with Python 3.9 or later. The script writes two files under `dist/`. Pass a directory as the first argument to choose another destination.

- `MoveCam.html` contains the full page, fonts and media. Download it and open it in a browser.
- `MoveCam-demo.zip` contains the site for a static web server. Extract it and serve the directory containing `index.html`. Keep `assets/` and `media/` beside that file.

Both versions use the same data and are for local research review. The [BEHAVE licence](https://virtualhumans.mpi-inf.mpg.de/behave/license.html) requires blurred faces for publication or public presentations. The original datasets’ restrictions on use and redistribution still apply.

## Playback and scores

- The cover uses 49 anonymised frames at 24 fps followed by a three-second virtual shot. Each example below it has a separate four-second timeline. Source sampling varies by scene and camera. Repeated frames preserve the available observations. The ten main examples show eight evaluated poses apiece.
- Only the opening video, poster and freeze frame use soft focus in place of a tracked face mask. The examples, gallery and wall keep their original crops and privacy masks, including the separate exercise ball recordings in **Camera shift**.
- In the gallery, 36 dynamic scenes have eight measured poses and four BOP scenes have four. The eight camera walks show a single static reconstruction projected along 16 input camera positions and from one fixed test camera. Use the previous and next frame controls to visit the measured instants. In a four-clip group the controls visit the union of the four timelines.
- The gallery reports **Input** for the recording camera, **This view** for the selected test camera, and **Moved** across all test cameras. Switching projections keeps the playback time. The gallery features selected examples. The leaderboard uses the full evaluation split.
- The red line follows the projected reference geometry, including occluded parts. The frame 9 orbit is a separate virtual view rendered at 181 angles. Its distances use the original camera pixel scale.
- The leaderboard pools scores over each model's scored scenes. Opening a model shows its sample count. The play link always selects that model in the exercise ball comparison. Replicated scores are averaged within each scene on the leaderboard. The player shows one run with its own clip score.
- The banana comparison hides model identities until you choose or reveal. It ranks the two reconstructions for the selected camera and reports Moved separately over all four withheld views.
- Select **Clutter** or **Hover** on the 13-source chart to inspect the corresponding experiment. The three shadow studies share one clock. The mug close-up applies the same 3.4× crop to both renderings; **Full scene** restores the other scale baseline. The coffee-machine divider clips two versions of the same pose and camera. Surface percentages are clip-level measurements, not the divider position.
- The box experiment holds a third camera fixed. The linked graph compares two cameras (8 + 8 frames) against one with 16 frames, or 8 when that control is selected. Both outlined points preserve time and frame allocation. The bars show mean viewing-ray error over all 60 clips, not the selected box’s error.

## Rebuild and verify

The checked-in site assets are sufficient for playback and packaging. Rebuilding them uses the benchmark Python environment, the local evaluation data, and the two sibling projects `../MoveCam/ICMLpaper` and `../video2codeholleywoodbench`.

- `python tools/build.py` exports the tables, clips, meshes, reference contours and virtual views. Use `python tools/build.py hero` to rebuild only the opening shot and its calibrated mesh. Crops and privacy masks match the selected source sequences. Review them again if you change the input data.
- `python tools/gallery.py` builds the gallery separately. Scene choices, fixed crops and face masks are in `tools/gallery_picks.py`. Use `python tools/gallery.py laptop tennis` to rebuild selected scenes. The gallery exporter checks scores against the frozen evaluation and uses the original source recordings where available.
- `python tools/check.py` checks the manuscript tables, cover registration, face diffusion and ball sharpness, orbit values, gallery coverage, stereo pairs, frame timelines and decoded media. It uses Pillow and imageio-ffmpeg.
- `CHROME=/path/to/chromium node tools/browser.cjs` exercises playback, autoplay fallback, reduced motion, keyboard, touch, chart links and synchronisation in desktop and mobile layouts. It requires puppeteer-core and a Chromium build with H.264 support. Pass an HTTP or file URL to test an export. File URLs are tested offline.

Font licences are in `assets/fonts/`.
