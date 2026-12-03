import type { Metadata } from "next";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { BLEND_MODELS } from "@/lib/openmeteo";

export const metadata: Metadata = { title: "About" };

const SOURCES = [
  {
    name: "National Weather Service — alerts",
    href: "https://www.weather.gov/documentation/services-web-api",
    what: "Every active warning, watch, advisory and statement — severe storms, tropical, flood, coastal, heat, winter, wind, fire, marine and more. Checked every minute. Zone-based alerts are outlined from NWS's own watch/warning map service.",
  },
  {
    name: "National Hurricane Center",
    href: "https://www.nhc.noaa.gov/",
    what: "Active storms with their forecast track, cone, coastal watches and warnings and past track, plus the 7-day tropical outlook. Checked every 10 minutes.",
  },
  {
    name: "Storm Prediction Center — storm reports",
    href: "https://www.spc.noaa.gov/climo/reports/",
    what: "Preliminary tornado, wind and hail reports for the last one to five days (SPC days run 12Z to 12Z).",
  },
  {
    name: "Storm Prediction Center — convective outlooks",
    href: "https://www.spc.noaa.gov/products/outlook/",
    what: "Categorical risk for days 1–3 and tornado, wind and hail probabilities for days 1–2. Hatched areas mark conditional intensity.",
  },
  {
    name: "Weather Prediction Center — excessive rainfall outlook",
    href: "https://www.wpc.ncep.noaa.gov/qpf/excessive_rainfall_outlook_ero.php",
    what: "The risk of rain heavy enough to cause flash flooding, days 1–5.",
  },
  {
    name: "NOAA MRMS (Multi-Radar Multi-Sensor)",
    href: "https://www.nssl.noaa.gov/projects/mrms/",
    what: "Radar for the continental US, colored rain, snow or mix: every NEXRAD radar mosaicked by NOAA, with its precipitation type for each square kilometer, and what falls near freezing settled by NOAA's hourly wet-bulb temperature. This server draws the last hour into map tiles itself, only while someone is looking.",
  },
  {
    name: "NOAA HRRR, via the Iowa Environmental Mesonet",
    href: "https://mesonet.agron.iastate.edu/",
    what: "Future radar: the High-Resolution Rapid Refresh model's simulated reflectivity, hour by hour for the next 18 hours, from the latest hourly run.",
  },
  {
    name: "National Digital Forecast Database",
    href: "https://digital.weather.gov/",
    what: "The National Weather Service's gridded forecast for the next week: temperature, feels-like, gusts, rain, rain chance, cloud cover and snow.",
  },
  {
    name: "National Weather Service — point forecasts",
    href: "https://www.weather.gov/documentation/services-web-api",
    what: "Each saved place's 7-day forecast: the forecasters' day and night wording, highs and lows, and new snow and precipitation from the same office's forecast grid. Fetched when you open a place, refreshed every 15 minutes.",
  },
  {
    name: "Open-Meteo",
    href: "https://open-meteo.com/",
    what: "Point forecasts from the weather models behind each place's 15-day snow blend — see below — and their last 16 days for the place's recent snow. Free for non-commercial use; data CC BY 4.0. Each model is refreshed about as often as it runs: hourly for HRRR, HRDPS and NBM, every few hours for the rest.",
  },
  {
    name: "USDA NRCS SNOTEL",
    href: "https://www.nrcs.usda.gov/resources/data-and-reports/snow-and-water-interactive-map",
    what: "Measured snow depth and snow water from about 900 automated stations in the western mountains, many on or beside ski areas. The nearest station within 20 miles stands in for a resort's base depth — resorts publish their own reports only through paid feeds — and its daily depth gains are the measured side of a place's last 15 days. Refreshed every 30 minutes.",
  },
  {
    name: "OpenSkiMap",
    href: "https://openskimap.org/",
    what: "The ski resort list: every operating, lift-served US ski area mapped in OpenStreetMap (© OpenStreetMap contributors, ODbL), with its height range. Which take the Epic or Ikon pass is kept by hand for each season. Built into the site, not fetched live.",
  },
  {
    name: "NIFC — Wildland Fire Interagency Geospatial Services",
    href: "https://data-nifc.opendata.arcgis.com/",
    what: "Every wildfire not yet declared out, with its size, containment and cause, and its mapped perimeter — the interagency record federal and state agencies report to. Fires checked every 5 minutes, perimeters every 15. It can trail what's happening on the ground by hours.",
  },
  {
    name: "NASA FIRMS VIIRS hotspots, via Esri Living Atlas",
    href: "https://firms.modaps.eosdis.nasa.gov/",
    what: "Heat detected by the VIIRS instruments on the Suomi NPP, NOAA-20 and NOAA-21 satellites in the last 24 hours, over the US and Canada. Each dot is a 375-meter pixel; satellites pass a few times a day, so a new fire can take hours to appear.",
  },
  {
    name: "NOAA Hazard Mapping System — smoke",
    href: "https://www.ospo.noaa.gov/products/land/hms.html",
    what: "Smoke plumes traced by NOAA analysts on GOES satellite imagery, by density, through the day. Shows yesterday's analysis until today's is drawn. This is smoke anywhere in the air column, not necessarily at the ground.",
  },
  {
    name: "EPA AirNow",
    href: "https://www.airnow.gov/",
    what: "The hourly Air Quality Index from EPA, state, local and tribal monitors in the US, and Canada's, colored by EPA category. Each monitor shows its worst pollutant — usually PM2.5 near smoke, ozone on hot afternoons. Readings arrive an hour or two after the hour.",
  },
  {
    name: "OpenFreeMap",
    href: "https://openfreemap.org/",
    what: "The map: streets, land cover, water and labels, as OpenMapTiles vector tiles of OpenStreetMap data, drawn by MapLibre GL in light or dark to match the theme. © OpenMapTiles, © OpenStreetMap contributors.",
  },
  {
    name: "Terrain Tiles on AWS Open Data",
    href: "https://registry.opendata.aws/terrain-tiles/",
    what: "Elevation for the map's terrain shading, and its 3D terrain when tilted. Mapzen's terrarium tiles, built from USGS, SRTM and other public elevation data.",
  },
  {
    name: "OpenStreetMap Nominatim",
    href: "https://nominatim.org/",
    what: "Place search when saving a location. Only runs when you press Search.",
  },
];

export default function AboutPage() {
  return (
    <PageBody>
      <PageHeader title="About Outside" subtitle="Severe weather, hazards and forecasts at a glance, from free public data." />

      <div className="space-y-8 text-sm leading-relaxed text-muted">
        <section>
          <h2 className="mb-2 text-base font-semibold text-text">Where the data comes from</h2>
          <ul className="space-y-3">
            {SOURCES.map((s) => (
              <li key={s.name}>
                <a
                  href={s.href}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="font-medium text-text underline-offset-2 hover:underline"
                >
                  {s.name}
                </a>
                <span className="block">{s.what}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-base font-semibold text-text">How the snow blend works</h2>
          <p className="mb-3">
            Every model below forecasts how much water falls. For each hour, Outside decides how much of it
            reaches this spot as snow, from the wet-bulb temperature at the spot&rsquo;s real elevation and any
            layer warm enough aloft to melt flakes. It then decides how fluffy that snow lands with the Kuchera
            method: the ratio rises as the warmest air the flakes fall through gets colder, counting only air
            above the ground, so a high resort isn&rsquo;t treated like the valley below it. Strong wind packs
            snow down, so it lowers the ratio. Models without upper-air temperatures borrow the others&rsquo;
            consensus.
          </p>
          <p className="mb-3">
            The models are then averaged, each weighted by how well it does at that range. Those weights are
            Outside&rsquo;s starting point; each place then learns from the last 30 days. Every model&rsquo;s
            forecasts from one, three and five days before each day are checked against the water that the
            nearest SNOTEL gauges measured — up to four within 30 miles, picked for height first, each 1,000 ft
            of difference counting as five miles. A model that has been running dry here has its precipitation
            raised, one running wet has it cut, and one whose daily totals have missed by less than the others
            counts for more. The less that has fallen lately, the less any of that moves.
          </p>
          <p className="mb-3">
            Height matters most. Models see mountains as smoothed ridges thousands of feet lower than the real
            ones, so they underdo how much more falls higher up. With gauges at different heights, Outside fits
            how much faster precipitation grows with height than the models show, and corrects for the spot&rsquo;s
            own height. A resort is worked out at its mid-mountain, base and summit separately: temperatures moved
            by the standard lapse rate, so the rain/snow line and snow ratio follow the height, and precipitation
            by that fitted gradient. OpenSnow&rsquo;s PEAKS model, trained on years of past storms, and its
            forecasters&rsquo; judgment aren&rsquo;t reproduced here.
          </p>
          <p className="mb-3">
            The last 15 days work the same way: HRRR, NBM, ECMWF IFS and GFS&rsquo;s own recent hours go
            through the same rain/snow split and snow ratio, weighted as the blend weights them at the start of a
            forecast. Beside them is what the nearest SNOTEL station measured: its depth gains day to day, counted
            only when its snow pillow gained water too or the gain is too big to be sensor noise. Settling makes
            those run low after a big storm.
          </p>
          <ul className="space-y-2">
            {BLEND_MODELS.map((m) => (
              <li key={m.key}>
                <span className="font-medium text-text">{m.name}</span>{" "}
                <span className="text-muted-dim">
                  {m.maker} · {m.resolutionKm} km{m.kind === "ensemble" ? " · ensemble" : ""}
                </span>
                <span className="block">{m.role}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-base font-semibold text-text">Where your settings live</h2>
          <p>
            Outside is sign-in only, with a passkey. Your saved places, filters and notification choices are kept
            in your account, the same on every device you sign in on. The account holds those settings and your
            passkeys&apos; public keys — no password, no email. New accounts can only be made from the tailnet. Everything else the server keeps is short-lived copies of the public feeds above, shared
            by everyone who opens it.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-base font-semibold text-text">Why some features need HTTPS</h2>
          <p>
            Browsers only offer your location and notifications to secure pages. Outside answers on your local
            network over plain HTTP and on your tailnet over HTTPS: everything works on the tailnet address,
            and on the local address the map, lists and place search work but location and notifications
            don&apos;t.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-base font-semibold text-text">Not an official warning source</h2>
          <p>
            Reports are preliminary and warnings can lag the source by a minute or more. For life-safety
            decisions, rely on NOAA Weather Radio, Wireless Emergency Alerts and local officials.
          </p>
        </section>
      </div>
    </PageBody>
  );
}
