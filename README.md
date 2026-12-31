# Preset2Template

**From presets to editable templates.**

A mobile-first, browser-only prototype for inspecting Alight Motion XML and exporting an experimental CapCut-oriented JSON interchange file.

## Current MVP

- Local XML file reading (no upload) with a 5 MB limit.
- XML well-formedness validation.
- Best-effort detection of layer/track nodes, keyframes, effects, canvas dimensions, and common property names.
- Compatibility notes and an experimental JSON export.
- Responsive interface designed for Android browsers.

## Important compatibility note

The exported `.capcut-experimental.json` is **not yet a verified CapCut Android project** and is not guaranteed to import into CapCut. CapCut's project/draft formats are version-dependent and not fully documented. The first release deliberately exports detected structure and metadata rather than claiming unsupported effects, assets, or keyframes were converted.

## Run locally

Serve this folder with any static web server, or enable GitHub Pages for the repository (Settings → Pages → Deploy from a branch → `main` / `/(root)`).

## Roadmap

1. Collect anonymized structural samples from different Alight Motion XML versions.
2. Improve schema-aware layer and keyframe parsing.
3. Map supported transforms and easing with explicit compatibility tests.
4. Validate CapCut Android draft packaging against a specific app version.
5. Add media relinking and template/share workflow only after import behavior is verified.

## Privacy

Files are parsed in the browser and are not sent to a server by this app.
