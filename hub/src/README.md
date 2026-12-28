# Learning Hub page source

The page that is served is one file, `hub/index.html`. Its source is kept here as parts, so a change touches only the
part it belongs to.

- `shell.html` is the page with the body of each large style and script block replaced by a marker that names a part.
- Each numbered file is one block, in page order: `01-styles.css`, `04-backend.js` (sign-in and the database),
  `05-checker.js` (answer checking), `06-core.js` (store, router, Today list), `08-math.js` (lessons, tests, saving
  his answers), `09-reading.js`, `10-readwrite.js`, `11-research.js`, `13-parent.js`, `14-answers.js` (answer book),
  `21-highlights.js` (Tutor tab), `22-helper.js` (math helper), `23-pad.js` (scratch pad), `24-viewport.js`,
  `33-pace.js` (his math pace: the dial, the bricks and his race), `25-fresh.js` (the build stamp and the move to a newer version), and so on.
  The first comment in each file says what it does.

To change the page:

1. Edit the part.
2. `python3 tools/hub_build.py` builds `hub/index.html` from the parts, byte for byte.
3. Run the test gate on the built file.
4. Commit the part and `hub/index.html` together. When the page has a build stamp, write the same stamp to
   `hub/version.json` in that commit.

Never edit `hub/index.html` by hand. `python3 tools/hub_build.py --check` says whether the page is what the parts
build, and the push hook refuses a push where it is not.
