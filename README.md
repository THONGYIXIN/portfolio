# Thong Yi Xin Portfolio

Responsive portfolio with a warm illustrated project desk, personal photo, project case studies and a playable Neon Clash arena.

## Files
- `dist/index.html`: portfolio content
- `dist/style.css`, `dist/studio.css`, `dist/arena.css`: responsive design and motion
- `dist/script.js`: project dialogs, filters and motion preference
- `dist/projects.json`: case studies
- `dist/`: original project artwork, notebook figures and user-supplied portrait
- `dist/previews/arena/`: standalone playable Neon Clash preview
- `dist/Thong_Yi_Xin_Resume.pdf`: corrected resume

## Arena provenance and scope
The arena engine, sound module and fighter portraits come from `Neon-Clash-CA2-CLEAN-CODE-BEFORE-SUBMISSION.zip`, the user's final BED CA2 project archive. This preview provides three sample fighter configurations and all four game modes. It adds a standalone selection interface, touch controls, a nonnegative frame delta guard, and lifecycle cleanup. The full Express/Drizzle/libSQL backend is not deployed; accounts, rewards, shop purchases and progression are not persisted here. The case study describes those features from the supplied project source. The earlier Pet Wellness showcase and its unrelated video link have been removed.

WARM and Mingle use the original project materials. Mingle is a product concept; WARM is a learning prototype. The portrait was supplied by the user and is displayed without image alteration.

## Preview / GitHub Pages
Serve `dist` over HTTP, e.g. `python -m http.server 8000 --directory dist`. For GitHub Pages publish the contents of `dist` at the branch root. No build step or API credentials are required. Keep the relative asset paths.
