# ExitWise – Know your exit before you reach

A mobile web app for Bengaluru’s Namma Metro. Type where you want to go and ExitWise tells you:

1. **Which station** to get off at
2. **Which exit** to take, with its landmark (for example “Exit D · Church Street Side”), walking distance and time, and whether it is step-free
3. **Which trains** to take from your starting station, including line changes at Majestic and RV Road

Design thinking project, XIME Bangalore. Not affiliated with BMRCL.

## Features

| Feature | What it does |
| --- | --- |
| Exit Card | Station, exit letter, landmark, walk time, step-free status, Street View of the exit, Google Maps walking directions |
| Smart exit choice | Compares the 5 nearest exits by real walking route (OSRM), not straight-line distance |
| Other options | Next-best exits and stations, one tap to switch; tap any exit pin on the map |
| Step-free filter | Shows only exits mapped as wheelchair-accessible |
| Journey planner | From any station or “Nearest to me”, with line changes and the direction to board |
| Next Stop Buzz | Ride mode vibrates, beeps and notifies one stop before your station and at each change. GPS tracking, plus a Demo ride for presentations |
| Walk-out Arrow | Compass arrow that points to your destination once you are outside |
| Station browser | All 83 stations by line, with every mapped exit |
| Works offline | Installable app; station and exit data and the app itself are cached, and search falls back to station and landmark names without internet |

## Data

- 83 stations, 235 exits (194 with landmark names) on the Green, Purple and Yellow lines
- Source: unofficial Namma Metro GTFS by Vonter (github.com/Vonter/bmrcl-gtfs, feed of 17 Aug 2026) and OpenStreetMap contributors (ODbL)
- The Pink Line stretch opened on 14 Nov 2026 is not in the open data yet
- Place search: Photon (Komoot) and Nominatim; walking routes: FOSSGIS OSRM; map tiles: CARTO; map library: Leaflet 1.9.4 (bundled in `vendor/`)

To refresh the data, clone the GTFS repo, unzip `gtfs/bmrcl.zip` into `gtfs/g/`, then run:

```
python3 tools/build_data.py <path-to-bmrcl-gtfs> data/metro.json
```

## Deploy to Vercel

No build step: it is a static site.

**Option A, replace your current project (recommended):**
1. Open the GitHub repository connected to your Vercel project (exitwise-gules).
2. Delete the old files and upload everything in this folder (keep the folder structure).
3. Commit. Vercel redeploys automatically. In Vercel’s project settings, set Framework Preset to “Other” and leave Build Command and Output Directory empty.

**Option B, Vercel CLI:**
```
npm i -g vercel
cd exitwise
vercel --prod
```

**Run locally:** `python3 -m http.server 8080` in this folder, then open http://localhost:8080. Location, compass and offline mode need https or localhost.

## Files

```
index.html            screens
styles.css            design
app.js                search, exit choice, journey, ride mode, walk-out arrow
data/metro.json       stations, lines and exits
sw.js                 offline cache
manifest.webmanifest  install as an app
vendor/leaflet/       map library
icons/                app icons
tools/build_data.py   rebuilds data/metro.json from the open data
```
