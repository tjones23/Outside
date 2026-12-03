# Outside

Severe weather at a glance: every live NWS warning, watch and advisory (severe
storms, tropical, flood, coastal, heat, winter, wind, fire, marine…), hurricane
and tropical-storm tracks and cones, the last few days of storm reports, SPC
and WPC outlooks, animated radar and forecast animations — HRRR future radar
and the NWS seven-day forecast — wildfires with their perimeters, satellite
hotspots, smoke and air quality, on one map, plus your saved places, and a
notification when a new warning covers one of them.

Everything comes from free public feeds, all keyless except the optional
Colorado road conditions. Outside is sign-in only, with a passkey: your places
and settings are kept in your account and follow you to every device.

Outside is the web app from [DamageTracker](https://github.com/tjones23/DamageTracker)
(an iOS/Android app), rebuilt as a standalone Next.js app in the style of
[WhatsGood](https://github.com/tjones23/WhatsGood) and hosted the same way.

## Setup

```bash
npm install
npm run check:sources   # verify every upstream is reachable
npm run dev             # http://localhost:3001
```

No keys are needed. `.env.example` lists the optional settings:
`OUTSIDE_CONTACT` — the contact sent in the User-Agent to the National Weather
Service and Nominatim, both of which ask for one. It defaults to this repo.
And `COTRIP_API_KEY` — a free key from CDOT's
[COtrip API portal](https://manage-api.cotrip.org/) that turns on road
conditions for Colorado resorts. Put it in `.env.local` (never commit it);
without it that section simply doesn't appear.

## Where the data comes from

| Source | What | How often |
| --- | --- | --- |
| [NWS API](https://www.weather.gov/documentation/services-web-api) | Every active alert — warnings, watches, advisories, statements | every minute |
| [NWS watch/warning map service](https://mapservices.weather.noaa.gov/eventdriven/rest/services/WWA/watch_warn_adv/MapServer) | Outlines of zone- and county-based alerts, joined to the above by CAP id | 2 min |
| NWS API zones | Outline of any zone the map service lacks (rare) | 7 days |
| [NHC](https://www.nhc.noaa.gov/) `CurrentStorms.json` + [tropical map service](https://mapservices.weather.noaa.gov/tropical/rest/services/tropical/NHC_tropical_weather/MapServer) | Active storms: forecast points, track, cone, coastal watches/warnings, past track; 7-day outlook | 10 min |
| [SPC storm reports](https://www.spc.noaa.gov/climo/reports/) | Preliminary tornado, wind and hail reports, 1–5 days | 5 min (today), 30 min (past days) |
| [SPC outlooks](https://www.spc.noaa.gov/products/outlook/) | Categorical (days 1–3), tornado/wind/hail probabilities (days 1–2) | 15 min |
| [WPC excessive rainfall](https://www.wpc.ncep.noaa.gov/qpf/excessive_rainfall_outlook_ero.php) | Flash-flood risk, days 1–5 | 15 min |
| [NOAA MRMS](https://www.nssl.noaa.gov/projects/mrms/) (`mrms.ncep.noaa.gov`) | Radar, last hour, colored rain, snow or mix (near-freezing precipitation settled by MRMS's hourly wet-bulb temperature); drawn into tiles by this server | 4 min, while radar is on |
| [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/) | HRRR simulated radar, hourly to 18 h, as tiles | 10 min |
| [NOAA NOMADS](https://nomads.ncep.noaa.gov/) grib filter | 10 m wind (U, V) from GFS (every 3 h to 5 days) and HRRR (hourly to 18 h, every third run), drawn by this server into u/v images for an animated wind layer at `/api/wind` — not on the map yet | new run checked every 10 min, while wind is polled |
| [NDFD WMS](https://digital.weather.gov/) | NWS 7-day gridded forecast: temperature, feels-like, gusts, rain, rain chance, cloud, snow; tiles come through this server (`/api/ndfd`), since the WMS sends no CORS headers | 10 min |
| [NWS API](https://www.weather.gov/documentation/services-web-api) `points` + `gridpoints` | A saved place's 7-day forecast: day/night periods, new snow and precipitation per day | 15 min (grid cell lookup: 7 days), on opening a place |
| [Open-Meteo](https://open-meteo.com/) forecast + ensemble APIs | A saved place's 15-day snow blend: HRRR, HRDPS, NBM, ECMWF IFS, GFS, ICON, GDPS, ECMWF AIFS, AIGFS; GEFS and AIFS ensembles — at a resort's mid-mountain, base and summit. Free for non-commercial use, CC BY 4.0 | 1 h (HRRR, HRDPS, NBM), 3 h (global), 6 h (ensembles), on opening a place |
| [Open-Meteo](https://open-meteo.com/) previous runs API + [USDA NRCS AWDB](https://wcc.sc.egov.usda.gov/awdbRestApi/swagger-ui/index.html) daily gauge and pillow water | Verification: each model's forecasts from 1, 3 and 5 days ahead over the last 30 days against what up to four nearby SNOTEL gauges measured, which corrects each model's precipitation, re-weights the blend, and fits how much more falls with height | 6 h, on opening a place |
| [NIFC WFIGS](https://data-nifc.opendata.arcgis.com/) | Wildfires not yet out (size, containment, cause) and their mapped perimeters | 5 min (fires), 15 min (perimeters) |
| [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/) VIIRS via [Esri Living Atlas](https://livingatlas.arcgis.com/) | Satellite fire hotspots, last 24 h, US and Canada | 15 min, while on |
| [NOAA HMS](https://www.ospo.noaa.gov/products/land/hms.html) | Smoke plumes by density, today's (UTC) analysis or yesterday's until today's is drawn | 30 min, while on |
| [EPA AirNow](https://www.airnow.gov/) hourly files (`files.airnowtech.org`) | Each monitor's AQI (worst of PM2.5, ozone, PM10, NO₂), newest published hour, US and Canada | 15 min, while on |
| [OpenFreeMap](https://openfreemap.org/) (OpenStreetMap, OpenMapTiles schema) | The map's streets, land cover and labels, as vector tiles drawn by MapLibre GL | — |
| [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) (Mapzen terrarium) | The map's terrain shading, and its 3D terrain when tilted | — |
| [Open-Meteo](https://open-meteo.com/) forecast API, `past_days` | A place's last 15 days of snow: HRRR, NBM, ECMWF IFS, GFS, through the blend's snow ratio | 1 h, on opening a place |
| [USDA NRCS AWDB](https://wcc.sc.egov.usda.gov/awdbRestApi/swagger-ui/index.html) (SNOTEL) | Measured snow depth and water: every station's latest depth for the lists, and the nearest station's last 15 days for a place | 30 min (station list: 1 day) |
| USDA NRCS AWDB daily water with `centralTendencyType=MEDIAN` | Snowpack map layer: each station's snow water as a share of the 1991–2020 median for the day, banded the way NRCS maps it; stations quiet for 4 days are left off, and medians under 0.5″ get no percentage (`src/lib/snowpack.ts`) | 3 h, while the layer is on |
| Resorts' own conditions — Vail Resorts pages (Keystone, Breckenridge, Vail, Beaver Creek, Crested Butte: `FR.snowReportData` and `FR.TerrainStatusFeed` inlined in the snow report and terrain pages) | Base depth, overnight / 24 h / 48 h / 7-day / season snow, conditions; every lift's status and hours, every trail's difficulty, open and groomed. A resort on one of these platforms is one line in `CONDITIONS_SITES` | 10 min, while a resort's snow tab or a list showing it is open |
| Powdr's `api.<resort>.com/api/v1/dor/` JSON (Copper Mountain, Eldora) | The same, from the newest snow report and the lift and trail lists | 10 min |
| [MountainNews](https://mtnpowder.com) feed (Winter Park, Steamboat, Arapahoe Basin) | The same. Read as each resort's own page does: its public config on `v4.mtnfeed.com` names the feed and a read-only token, then the feed | 10 min |
| Aspen Snowmass's `SnowReport` and `GroomingReport` feeds (Aspen Mountain, Snowmass) | Snow, open lift and trail counts, every trail — Aspen doesn't list lifts one by one | 10 min |
| Telluride's [snow report](https://tellurideskiresort.com/snow-report/) page | The same, from its server-rendered markup | 10 min |
| Loveland's [snow report](https://skiloveland.com/snow-report/) and [trail & lift report](https://skiloveland.com/trail-lift-report/) pages | The same, from their server-rendered markup; open counts from the snow report, since the trail report isn't updated for daily closures | 10 min |
| Powderhorn's [conditions](https://www.powderhorn.com/conditions/) page | Snow figures (blank until its first report), lifts by area, and every run from its grooming report, from its server-rendered markup | 10 min |
| Wolf Creek's [snow report](https://wolfcreekski.com/wcs-snow-report/) page | Snow, midway and summit depths, lifts running and the share of terrain open — Wolf Creek doesn't list lifts or runs one by one | 10 min |
| Resorts' webcams — [Roundshot](https://www.roundshot.com/) (`backend.roundshot.com/cams/<id>/default`), [HDRelay](https://hdrelay.com/) (`watch.hdrelay.io` posters, `img.hdrelay.com` frames), YouTube live thumbnails (`i.ytimg.com`), [CamStreamer](https://camstreamer.com/) embeds, which redirect to the YouTube stream they're showing, [Brownrice](https://brownrice.com/) snapshots (`player.brownrice.com/snapshot/<cam>`), and Vail Resorts' stills (`cache.snow.com/Mtncams`) | Each cam's newest image, when it was taken where the provider says, and where to watch it, at `/api/webcams?id=<resort id>`, for a resort's Cams tab; the browser loads the pictures from the providers. The cams are kept by hand in `WEBCAM_FEEDS` (`src/lib/webcams.ts`) | 5 min |
| [Nominatim](https://nominatim.org/) | Place search when saving a location | on submit only |
| [CDOT COtrip](https://manage-api.cotrip.org/) (`data.cotrip.org`, optional, free key) | Colorado road conditions, incidents (closures, chain and traction laws, crashes), planned events and I-70 travel times, matched by route and mile point to each Colorado resort's usual drive, and drawn on the map: each stretch's line, simplified to about 20 m (`src/lib/roads.ts`) | 5 min, while resorts are on screen or the roads layer is on; one fetch serves both |
| CDOT COtrip `weatherStations`, `snowPlows` (same key) | Road weather stations — air and pavement temperature, wind, the pavement sensor's state (NTCIP codes), grip — converted from °C and m/s; and snowplows out driving, from the GPS feed of CDOT's whole fleet (~36 pages), with parked plows and stale fixes left out (`src/lib/road-weather.ts`) | stations 5 min, plows 3 min, while each layer is on |

## Pages

- **Map** — alerts, hurricanes, reports, shaded damage areas, the selected
  SPC or WPC outlook (with conditional-intensity hatching), radar or a
  forecast animation, and wildfires: each fire sized by acres and colored by
  containment, its perimeter, and — when switched on — satellite hotspots,
  smoke and air-quality monitors — and Colorado road conditions: CDOT's state highways colored dry, snow or ice, traction law, chain law or closed, with a dot for each closure, crash and roadwork zone (tap either for CDOT's note); CDOT's road weather stations, a pill per station with the air temperature colored by the pavement (dry, wet, snow, ice — tap for pavement temperature, wind and grip); the snowplows out working, each an arrow turned the way it's headed; and snowpack across the West, a snowflake per SNOTEL station colored by its snow water as a share of the median for the day, with the percentage at its center (tap for the water, the median and the usual peak). Your saved places show as stars, named when zoomed in; tap one for its place sheet. Tap anywhere to list every alert there — zone-based
  alerts stack. A banner tells you when you're inside a warning (or a watch
  or advisory), or near recent reports; storm pills fly to each active storm.
  The basemap is a terrain-shaded street map in the spirit of Apple Maps'
  Explore mode, faded while radar or a forecast plays. The map is MapLibre
  GL: drag with two fingers (or right-drag) to rotate and tilt; tilted, the
  terrain rises in 3D.
- **Reports** — every report, newest first, or within 50 / 100 / 250 miles of you.
- **Alerts** — every alert, filtered by hazard family (severe, tropical,
  flood, coastal, heat, winter, wind, fire, marine, other) and tier (warning,
  watch, advisory, statement), by recency, severity or distance.
- **Places** — two tabs. *Favorites*: where you are, pinned on top, then
  saved places in your own order, each with a one-line status and the
  nearest SNOTEL snow depth. *Ski resorts*: every lift-served ski area in the
  state you're in (or one you pick), nearest first or in your own order,
  filtered by name and by Epic / Ikon / independent; star one to add it to
  favorites. A resort links to its website. Open any place for the warnings covering it, then tabs for its
  7-day NWS forecast (snow and precipitation amounts per day), snow (depth
  on the ground from the nearest SNOTEL, the last 15 days modeled and
  measured, and a 15-day blend across eleven weather models with each day's
  range), the reports within 50 miles, and, for a resort with webcams, its
  cams: each one's newest picture where we read them (28 resorts so far),
  and a link to the resort's webcam page. The last tab used is remembered
  in the browser. A Colorado resort also shows *Getting there* (with a
  COtrip key — see below): how the usual drive is right now, I-70 travel
  times both ways, closures, chain and traction laws, crashes and lane
  closures on the way, planned closures in the next day, and each stretch's
  reported condition. Its row in the lists gets a line when something
  changes the trip — a closure, a chain or traction law, snow or ice on the
  road, or slow traffic.
- **Settings** — your account, the theme, and notifications for new warnings
  at your places, or anywhere — and, with a COtrip key, for the roads to
  your favorite Colorado resorts: a closure, chain law or traction law that
  starts on the usual drive, one notification per incident however many
  favorites it's on the way to ("US 40 closed — on the way to Steamboat").
  Like warnings, the first check only records what's already posted, and
  checking happens while a tab is open (every 5 minutes for roads).

## Accounts

Required, and passkey-only: no password or authenticator code — a passkey is
the device plus Face ID, Touch ID or its passcode, and can't be phished.
Outside's accounts and passkeys are its own, made and stored by Outside; they
have nothing to do with any other app on the tailnet. What an account holds is
the settings a browser would otherwise keep: saved places, filters (map,
reports, alerts), notification choices, the ski-resort list's state and
order, the place sheet's last tab, and the theme.

- **Sign-in gate.** Without a live session the only thing reachable is
  `/login` (and the icons it shows): every other page redirects there, and
  `/api`, the map worker, files and other Server Actions answer 401
  (`src/proxy.ts`, `src/lib/access.ts`). Because passkeys need HTTPS, the
  plain-HTTP LAN address can only show the login page's "use the HTTPS
  address" note.
- **Making one.** On the login page, pick a name and your device makes a new
  passkey for Outside. The form only appears from the tailnet and from this
  Mac — the public (Funnel) address doesn't show or allow it, so a public
  link can't fill the database with strangers' accounts. A tailnet visitor is known by the `Tailscale-User-Login` header
  `tailscale serve` adds when it can, or else by the Tailscale address
  (100.64.0.0/10, `fd7a:115c:a1e0::/48`) serve reports in `X-Forwarded-For`;
  Funnel visitors come from public addresses. Whatever that browser had
  saved becomes the account's.
- **Signing in** works from anywhere Outside is on HTTPS, Funnel included.
- **A passkey belongs to its address.** One made at
  `https://outside.<tailnet>.ts.net` doesn't work at `http://localhost:3001`,
  or the other way round. Settings says which passkeys work where, and adds
  more. Passkeys in iCloud Keychain or Google Password Manager reach your other
  devices without that. An account can't drop its last passkey.
- **Syncing.** Each browser keeps a local copy in localStorage, so pages never
  wait on the server. Every change is sent up within half a second, and the
  account is fetched again when you come back to the tab, so a place saved on
  the phone shows up on the laptop. The account wins, except for a change still
  on its way up. Signing out returns that browser to the defaults and the login page. Which
  warnings a device has already announced stays per device and never syncs.
- **Sessions** last 90 days without a visit, and a year at most.
- **Storage.** A SQLite file at `.outside/accounts/production/outside.db`
  (`development/` for `next dev`; `OUTSIDE_DATA_DIR` overrides), owner-only and
  gitignored. Needs Node 24.7+ for `node:sqlite`.
- **From this Mac's terminal:** `npm run accounts` lists accounts;
  `npm run accounts -- sign-out <name>` and `npm run accounts -- delete <name>`
  do what they say. Add `--dev` for the dev server's. A lost last passkey can't
  be recovered: delete the account here and make a new one.
- **One gap in `lan` mode.** The server listens on 0.0.0.0, so a device on
  your network can reach it directly and forge the tailnet identity or address headers
  that `tailscale serve` normally stamps. That's enough to *make* an
  account, but not to get into anyone else's. Tailnet-only hosting doesn't
  have the gap.

## Architecture

```
src/lib/               pure, framework-free, unit-tested
  alerts.ts            NWS GeoJSON → StormAlert; outline joins; sorting
  alert-catalog.ts     every NWS event → hazard family, color, priority
  tropical.ts          NHC storms and outlook → TropicalData
  forecast.ts          HRRR (IEM) and NDFD (WMS) → animation frames
  point-forecast.ts    NWS points/forecast/grid → a place's 7 days with snow and precip
  openmeteo.ts         the blend's models, their weights by lead time, Open-Meteo parsing
  snow-ratio.ts        rain/snow split (wet-bulb, warm layer) and Kuchera snow ratio
  snow-blend.ts        per-model snow → half-day totals → weighted blend and ranges, at each height
  snow-verify.ts       models' past forecasts vs SNOTEL gauges → per-model correction, weights, height gradient
  snow-past.ts         the models' last 15 days through the same snow ratio
  resort-conditions.ts a resort's own snow report and lift/trail status: the sites, shared types and helpers
  conditions-*.ts      one reader per resort platform: vail, powdr, mtnpowder, aspen, telluride, loveland, powderhorn, wolfcreek
  webcams.ts           resorts' webcams: each resort's cams and the shared types
  webcams-*.ts         one reader per camera provider: roundshot, hdrelay, youtube (and CamStreamer), brownrice, snowcom
  snotel.ts            SNOTEL stations, depths, nearest station, measured new snow
  snowpack.ts          SNOTEL snow water vs. median, NRCS bands, for the map layer
  resorts.ts           ski resorts: which state you're in, filter, sort, custom order
  reports.ts           SPC CSV → StormReport; convective days (12Z–12Z)
  outlook.ts           SPC / WPC outlook GeoJSON → features + hatch lines
  mrms.ts              MRMS GRIB2 (PNG-packed) → rain/snow/mix radar tiles
  precip-type.ts       radar frame URLs, zooms and colors, for the browser
  wind.ts              GFS / HRRR 10 m wind GRIB2 (simple-packed, lat/lon or Lambert) → u/v PNG frames
  damage-areas.ts      reports → clustered, buffered "damage" blobs
  wildfire.ts          WFIGS fires and perimeters, VIIRS hotspots (ArcGIS GeoJSON)
  smoke.ts             HMS smoke KML → plumes
  air-quality.ts       AirNow hourly CSV → monitors with AQI
  filters.ts           per-browser filters and what passes them
  nearby.ts            "near me" and saved-place status
  notifications.ts     which new warnings deserve a notification
  client-store.ts      filters, places, settings — localStorage, the account's local copy when signed in
  synced-prefs.ts      which of those an account carries, and what the server will store
  pref-reconcile.ts    merging a browser's copy with the account's
  account-sync.ts      sending each change up to the account
  request-source.ts    tailnet / this Mac / anywhere else; the passkey host
src/server/            accounts: node:sqlite database, sessions, passkeys (SimpleWebAuthn)
src/app/actions/       the account's Server Actions
  sources/upstream.ts  every upstream request (uncached, used by scripts too)
  sources/cached.ts    the same behind `use cache` + named cacheLife profiles
src/app/api/*          alerts, reports, outlook, radar, wind, tropical, forecast, point-forecast, snow-blend, snow-past, snow-depth, snowpack, resort-conditions, webcams, fires, hotspots, smoke, air, geocode — polled by the page
src/components/        UI; the map is hosted in the root layout (see MapHost)
scripts/               launchers' shared shell, lid-hold registry, source check
```

The server returns the same unfiltered data to everyone, so one cache entry
serves every browser; each browser applies its own filters. Upstream failures
are cached for 30 seconds rather than thrown, so an outage costs one upstream
request per feed every half minute, and the page keeps its last good data
while it retries.

The core logic is a TypeScript port of DamageTracker's C# `DamageTracker.Core`,
with two fixes: report ids are stable across refreshes, and report days follow
SPC's 12Z convective day for both file names and labels.

## Commands

```bash
npm run dev            # dev server on :3001
npm run build          # production build
npm test               # unit tests
npm run typecheck
npm run lint
npm run check:sources  # hit every upstream, print pass/fail + timings
npm run check:webcams  # find resort webcam links that have gone 404, and cams that no longer read
npm run accounts       # list accounts (sign-out <name>, delete <name>; --dev)
```

## Hosting it

Same launchers as WhatsGood. Double-click either in Finder for a menu, or pass
a command:

```bash
./run-dev.command start      # dev server with hot reload
./run-prod.command rebuild   # new production build (restarts it if running)
./run-prod.command start     # serve the last build, to this Mac only
./run-prod.command lan       # ...and to this network, plain HTTP   (lan off to undo)
./run-prod.command tailnet   # ...and to the tailnet, over HTTPS    (tailnet off to undo)
./run-prod.command public    # ...and to the internet, via Tailscale Funnel (public off to undo)
./run-prod.command stop      # stop serving and withdraw from both
./run-prod.command setup     # once: let hosting keep a closed-lid Mac awake
```

| | Address |
| --- | --- |
| This Mac | `http://localhost:3001` |
| This network | `http://<lan-ip>:3001` |
| Tailnet | `https://outside.<tailnet>.ts.net` |
| Public | same address as Tailnet, once `public` is on |

**`public` means anyone with the link**, not just your tailnet — Tailscale
Funnel proxies the same address onto the internet. The `*.ts.net` certificate
is visible in public certificate-transparency logs, so the address can be
found without being shared. Place search (`/api/geocode`) is rate-limited per
visitor and site-wide, since it runs under this server's own identity against
an upstream that bans abusive IPs; everything else just serves shared cached
copies of public feeds. `public off` returns to tailnet-only.

**Location and notifications need HTTPS.** Browsers only offer them to a
secure page. They work on `localhost` and the tailnet address; on the plain-HTTP
LAN address the map, lists and place search work, and the app explains why the
other two are missing. On iPhone and iPad, notifications also require adding
Outside to the Home Screen.

Notifications come from the open page checking for new warnings once a minute —
there is no push server. Close every tab and nothing arrives. Outside is not an
official warning source.

**Its own Tailscale node.** On the tailnet, Outside isn't a second port on
this Mac's own Tailscale — it logs in as a separate node (named `outside` by
default; override with `OUTSIDE_TS_HOSTNAME`), via its own userspace
`tailscaled` that only this launcher runs. That's what gives it a clean
address with no port, and it never touches whatever Tailscale this Mac
otherwise uses (WhatsGood's launcher, if it's here too, is left alone). It
needs a one-time login the first time `tailnet` or `public` runs — open the
URL it prints — and, in the Tailscale admin console, "Disable key expiry"
on the `outside` node so it doesn't need another login in ~180 days. State
(including its login keys) lives in `.outside/tailscale/`, gitignored.
Change the port it serves on with `OUTSIDE_TS_PORT` if 443 is ever taken on
that node.

**Running alongside WhatsGood.** Both apps host from the same Mac on
different ports (WhatsGood 3000, Outside 3001) and different Tailscale
nodes, so neither can collide with the other's port or address.
`pmset -a disablesleep` is one switch for the whole machine, so the
closed-lid hold is shared through `scripts/lid-hold.sh` (identical in both
repos): sleep is re-enabled only once neither app is hosting, and either
app's sudoers rule serves both.

Everything else — `next start` rather than `next dev`, sleep held off only
while hosting, a failed rebuild restoring the previous build, servers detached
from the terminal — works exactly as described in WhatsGood's README.

## Known limitations

- **Radar covers the continental US only**, and is drawn by this server:
  tiles through zoom 9 (stretched beyond), the last hour at four-minute steps.
  MRMS tells rain from snow but has no sleet or freezing-rain class, and
  calls much wet snow near freezing "cool stratiform rain": that is drawn by
  the model wet-bulb temperature (snow to 1 °C, mix to 2 °C, rain above),
  which NCEP posts hourly and about two hours late. The first
  view after a quiet spell waits a few seconds while frames are drawn.
- **Zone-based alerts are outlined from a second NWS service.** If that
  service is down they still list, but can't be drawn or checked against your
  places until it's back. Outlines are simplified to about a kilometer.
- **Defaults hide the noisiest families.** Marine alerts (small-craft
  advisories blanket every coast) and statements (Hazardous Weather Outlooks
  and the like) are off until you turn them on in Filters.
- **Forecast animations load frame by frame**, nearest-to-now first, to go easy
  on IEM's and NWS's servers; HRRR steps hourly rather than every 15 minutes
  for the same reason.
- **Wildfire data trails the fire line.** A new fire reaches WFIGS only once
  dispatch enters it, and most perimeters are remapped once a day after night
  infrared flights. Containment is unreported for many new starts, which are
  drawn with the active fires. There are no evacuation zones: no national
  public feed of them exists.
- **Hotspots come from polar-orbiting satellites** that pass a few times a
  day, so a fire can burn for hours before its first one appears; a hotspot is
  any hot 375 m pixel — industrial flares and farm burns included.
- **Smoke is the whole air column**, as seen from above — not a measure of
  air quality at the ground. The AirNow monitors are that measure, but only
  where there's a monitor, and an hour or two behind.
- **Reports are preliminary.** SPC's feed is unfiltered first reports and can
  contain duplicates of the same event.
- **Public hosting shares one Mac's bandwidth.** Each open map tab pulls
  about 275 KB a minute of alerts plus map imagery, and Tailscale limits
  Funnel bandwidth — fine for friends and family, not a big audience. The Mac
  has to stay on and hosting for the public link to work.

## Attribution

Alerts and forecast grids: National Weather Service. Tropical: National
Hurricane Center. Reports and convective outlooks: NOAA Storm Prediction
Center. Excessive rainfall: NOAA Weather Prediction Center. Radar: NOAA MRMS.
Future radar: NOAA HRRR via the Iowa Environmental Mesonet. Wildfires and
perimeters: NIFC WFIGS. Hotspots: NASA FIRMS (VIIRS) via Esri Living Atlas.
Smoke: NOAA NESDIS Hazard Mapping System. Air quality: EPA AirNow. Map:
OpenFreeMap, © OpenMapTiles, © OpenStreetMap contributors; terrain: Mapzen
Terrain Tiles on AWS. Place search: Nominatim, © OpenStreetMap contributors.
Snow depth: USDA NRCS SNOTEL. Ski resorts: OpenSkiMap, © OpenStreetMap contributors (ODbL).
