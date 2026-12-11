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
| Journey planner | From any station or “Nearest to me”, with line changes, the direction to board, and the platform number to go to at the start and at each change |
| Google Maps view | Results and station pages open on a Google Maps view (no API key needed); a second tab shows the exits and the walking route |
| Next Stop Buzz | Ride mode vibrates, beeps and notifies one stop before your station and at each change. GPS tracking, plus a Demo ride for presentations |
| Walk-out Arrow | Compass arrow that points to your destination once you are outside |
| Station browser | All 83 stations by line, with every mapped exit and the platform for each direction |
| Works offline | Installable app; station and exit data and the app itself are cached, and search falls back to station and landmark names without internet |

## Data

- 83 stations, 235 exits (194 with landmark names) on the Green, Purple and Yellow lines
- Source: unofficial Namma Metro GTFS by Vonter (github.com/Vonter/bmrcl-gtfs, feed of 17 Aug 2026) and OpenStreetMap contributors (ODbL)
- The Pink Line stretch opened on 14 Nov 2026 is not in the open data yet
- Place search: Photon (Komoot) and Nominatim; walking routes: FOSSGIS OSRM; map tiles: OpenStreetMap standard; map library: Leaflet 1.9.4 (bundled in `vendor/`)

To refresh the data, clone the GTFS repo, unzip `gtfs/bmrcl.zip` into `gtfs/g/`, then run:

```
python3 tools/build_data.py <path-to-bmrcl-gtfs> data/metro.json
```

## Google Maps

The map uses Google's keyless embed (`maps.google.com/maps?q=LAT,LON&output=embed`), so it works on any host without an API key and shows a pin at the place.
For a walking route drawn inside the Google map, create a free **Maps Embed API** key in Google Cloud Console, restrict it to your Vercel domain, and paste it into `GMAPS_KEY` at the top of `app.js`. The Embed API has no usage charge.
With no signal, the app opens on its own exit map instead.

## Platform numbers

Taken from `platform_code` in the GTFS feed and stored per line and direction in `data/metro.json` (`lines[].pf`). They are shown with a note to follow station signs if they differ.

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
