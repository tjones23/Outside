/**
 * Resorts' webcams, read from the camera companies that host them rather
 * than from the resorts' own pages.
 *
 * Most resorts embed cams from a handful of providers, each read the same
 * way for every resort (`webcams-*.ts`):
 *
 * - **roundshot** — 360° panoramas, every ten minutes.
 * - **hdrelay** / **hdrelay-frames** — HDRelay live cams' newest snapshot.
 * - **youtube** — a live stream's thumbnail.
 * - **camstreamer** — a CamStreamer embed, which points at a YouTube stream.
 * - **brownrice** — a Brownrice live cam's newest snapshot.
 * - **snowcom** — a still on Vail Resorts' `cache.snow.com`, overwritten in place.
 *
 * The cams themselves are kept by hand in `WEBCAM_FEEDS`, found on each
 * resort's webcam page (`webcams` in `public/resorts.json`).
 * `npm run check:webcams` reads every one and lists those that have gone.
 */

export type WebcamSource =
  | { kind: "roundshot"; /** The number or hash in `backend.roundshot.com/cams/<id>`. */ cam: string; page?: string }
  | { kind: "hdrelay"; /** "cam_…", from `watch.hdrelay.io/player.html?cam=`. */ cam: string }
  | { kind: "hdrelay-frames"; /** The camera's UUID, from `img.hdrelay.com/frames/<uuid>/…`. */ camera: string; profile?: string }
  | { kind: "youtube"; /** The live video's id. */ video: string }
  | { kind: "camstreamer"; /** "embed/<key>" or "yt-embed/<id>/S-<n>". */ embed: string }
  | { kind: "brownrice"; /** From `player.brownrice.com/embed/<cam>`. */ cam: string }
  | { kind: "snowcom"; /** The file name in `cache.snow.com/Mtncams/<file>`. */ file: string };

export type WebcamProvider = "roundshot" | "hdrelay" | "youtube" | "brownrice" | "snowcom";

export interface Webcam {
  name: string;
  source: WebcamSource;
}

export interface WebcamFeed {
  /** The resort's id in `public/resorts.json`. */
  resortId: string;
  name: string;
  /** IANA zone, for cams that stamp their images in local time (Roundshot). */
  timeZone: string;
  cams: Webcam[];
}

/** A cam's newest image, read. */
export interface WebcamImage {
  name: string;
  provider: WebcamProvider;
  imageUrl: string;
  /** When the image was taken, epoch ms, where the provider says. */
  takenAt: number | null;
  /** Where a person can watch it, or null to use the resort's webcam page. */
  watchUrl: string | null;
}

export interface ResortWebcams {
  resortId: string;
  name: string;
  cams: WebcamImage[];
  /** One line per cam that couldn't be read. */
  errors: string[];
}

const DENVER = "America/Denver";
const LOS_ANGELES = "America/Los_Angeles";
const NEW_YORK = "America/New_York";
const CHICAGO = "America/Chicago";

const roundshot = (name: string, cam: string, page?: string): Webcam => ({ name, source: { kind: "roundshot", cam, page } });
const hdrelay = (name: string, cam: string): Webcam => ({ name, source: { kind: "hdrelay", cam } });
const hdrelayFrames = (name: string, camera: string, profile?: string): Webcam => ({
  name,
  source: { kind: "hdrelay-frames", camera, profile },
});
const youtube = (name: string, video: string): Webcam => ({ name, source: { kind: "youtube", video } });
const camstreamer = (name: string, embed: string): Webcam => ({ name, source: { kind: "camstreamer", embed } });
const brownrice = (name: string, cam: string): Webcam => ({ name, source: { kind: "brownrice", cam } });
const snowcom = (name: string, file: string): Webcam => ({ name, source: { kind: "snowcom", file } });

const ASPEN_POWER_OF_FOUR = roundshot("The Power of Four", "90", "https://aspen.roundshot.com/power-of-four");

/** Summit at Snoqualmie's cams, all on one page for its three base areas. */
const SNOQUALMIE_ALPENTAL = [
  camstreamer("Alpental Base Area", "embed/NGuSbRSJyOJLLfafRPZsW8AR5KwumAsKQehw7Gwy"),
  camstreamer("Alpental Mid Mountain", "embed/1YTKigZZMcTdoGQChDNXgUCOKbiPlb1IpAszCo7p"),
  camstreamer("Alpental Top", "embed/a9V1ciODovvZjDVJ7ySHFMBhfRq5Z8Dhs4wYbBMw"),
];
const SNOQUALMIE_SUMMIT = [
  camstreamer("Summit West", "embed/PZyoJBnQWsgYwwHoRAmjihHkxPi4lD8yZSOFkJZk"),
  camstreamer("Summit Central Base Area", "embed/fd40qLVRwed5kxqpbDiphgPpYnRZRoEP9bCGBE20"),
  camstreamer("Central Express", "embed/QmtJtO3Wu8E9ENHmhB7piw3WgETrtRAW18bz69ib"),
  camstreamer("Silver Fir Base Area", "embed/QOEw0n5iYoDuo29nGI2ROCZhB3nwB2KSF5jEPy99"),
];

export const WEBCAM_FEEDS: WebcamFeed[] = [
  {
    resortId: "1e281ff389476a82150ad7ef7be5f1ea48edd5e5",
    name: "Arapahoe Basin",
    timeZone: DENVER,
    cams: [
      hdrelay("Snow Stake", "cam_arapahoe_basin_snow_stake_camera_1790623452872"),
      hdrelay("Pali", "cam_arapahoe_basin_pali_cam_1790623627806"),
      hdrelay("Black Mountain Lodge", "cam_arapahoe_basin_black_mountain_lodge_1790623952319"),
      hdrelay("Patrol Headquarters", "cam_arapahoe_basin_patrol_headquarters_1790624063379"),
    ],
  },
  {
    resortId: "2a2d5ad1138c3aac0abe644e073bee96589412d4",
    name: "Aspen Mountain",
    timeZone: DENVER,
    cams: [roundshot("Sundeck", "91", "https://aspen.roundshot.com/aspen"), ASPEN_POWER_OF_FOUR],
  },
  {
    resortId: "0469463129ab65721499780f98a6394662564f32",
    name: "Aspen Highlands",
    timeZone: DENVER,
    cams: [roundshot("Pyramid Peak and Maroon Bells", "89", "https://aspen.roundshot.com/highlands"), ASPEN_POWER_OF_FOUR],
  },
  {
    resortId: "aecc514c89c8ea9a6b3b8bac5e7468ef23917b60",
    name: "Buttermilk",
    timeZone: DENVER,
    cams: [roundshot("Pyramid Peak and Aspen Highlands", "87", "https://aspen.roundshot.com/buttermilk"), ASPEN_POWER_OF_FOUR],
  },
  {
    resortId: "ab35349ba4e03d734a486561e99d5be0b772449f",
    name: "Snowmass",
    timeZone: DENVER,
    cams: [
      roundshot("Elk Camp Summit", "88", "https://aspen.roundshot.com/snowmass"),
      roundshot("Sam's Knob", "797", "https://aspen.roundshot.com/snowmass-samsknob"),
      ASPEN_POWER_OF_FOUR,
    ],
  },
  {
    resortId: "d4086b2e9d44022ca27bde811816b5a4fc859c87",
    name: "Big Sky",
    timeZone: DENVER,
    cams: [
      camstreamer("Lone Peak Tram", "embed/hcsmYlCWjirEU86zfXwaFGyX7w6GL3xJ3M3TkbZf"),
      camstreamer("Everett's 8800", "embed/dmy0fkeL3LXtkQnzlK5Td1QrVGSt08aM8IVVmE08"),
      camstreamer("Headwaters Snow Stake", "embed/79477d2888e3958/S-53010"),
      camstreamer("Andesite Snow Stake", "embed/d769e9f2b4ef400/S-47977"),
      camstreamer("Golf Course", "embed/bvRmCc5qmXcMEJ02xMlIAL4cg3291Tfj0pzIp9tW"),
    ],
  },
  {
    resortId: "ab2b5807422f8a412c013e32e73b521f76a65d98",
    name: "Brighton",
    timeZone: DENVER,
    cams: [
      youtube("Top of Crest Lift", "Zv8HYwaXjBg"),
      youtube("Molly Greens View", "uZ24vqOWEkQ"),
      youtube("Milly Express", "N-d3MuOagLg"),
      youtube("Explorer Lift", "vMwQRjlfqtA"),
      youtube("Majestic Uphill", "Y4jUF38n3gM"),
      youtube("Parking Lot", "4a-3iEM7bHk"),
    ],
  },
  {
    resortId: "ae0e274a9fc96243d875dc6157c6608e5ed56a84",
    name: "Buck Hill",
    timeZone: CHICAGO,
    cams: [camstreamer("Plaza", "yt-embed/27319755785400e/S-362")],
  },
  {
    resortId: "be947d2fd75d6b470d4425f7e30387c11447c0e4",
    name: "Caberfae Peaks",
    timeZone: "America/Detroit",
    cams: [
      youtube("North Peak", "H8eQ0D_tQis"),
      youtube("South Peak", "v9KxVxwzU9g"),
      youtube("East Peak Triple", "DYIAd-5x48w"),
      youtube("Arlo's Deck", "tq-COKfY29I"),
    ],
  },
  {
    resortId: "0bab3102857cf4c7243d3db844c283a24413fa28",
    name: "Copper Mountain",
    timeZone: DENVER,
    cams: [
      hdrelay("Union", "cam_copper_mountain___union_1790871057199"),
      hdrelay("Center Village", "cam_copper_mountain___center_village_1791904709663"),
      hdrelay("Super Bee", "cam_copper_mountain___super_bee_1791911334637"),
      hdrelay("Excelerator", "cam_copper_mountain___excelerator_1791911614707"),
      hdrelay("Terrain Park", "cam_copper_mountain___terrain_park_1791911112236"),
    ],
  },
  {
    resortId: "b7a200210f3dac1b9a5ca7b71429e6205c8c413e",
    name: "Deer Valley",
    timeZone: DENVER,
    cams: [
      camstreamer("Empire Express", "embed/5JJMkCuxzOl52j8pMT9Fc6wNrJkeVLlPl75l2nPD"),
      camstreamer("Revelator Express", "embed/cgVMhgI2Dht1tLyFW28p4r4uoCgka4wGNgL3npJ0"),
    ],
  },
  {
    resortId: "2b812055300b5107fc2ffed8f5ae27a4c4f94f0a",
    name: "Jackson Hole",
    timeZone: DENVER,
    // Its page also has a summit panorama (12a4b2c24cd515e0a115d4a0f59ef7f8), which stopped updating on 1 Dec 2026.
    cams: [roundshot("Rendezvous Mountain", "6f7dc91857e22fe329e8bdeef5ee5750")],
  },
  {
    resortId: "1f94daed2b308fa325be064eebc82535fcc3861b",
    name: "June Mountain",
    timeZone: LOS_ANGELES,
    cams: [
      camstreamer("Chalet", "embed/tE4lQnjGNYDmWJGJR8cq5ZFfk1ayE3eGsk1s9Efk"),
      camstreamer("Patrol", "embed/fe1S3BCV9oWLDdx7eOnpCmwgykoYQ7Qk4i3Wr8oE"),
      camstreamer("J3", "embed/w9LUOU7DhJifalaO87SUPE9jF9cNytXkD7INTyy0"),
    ],
  },
  {
    resortId: "7d855b81e131f7cb7bdbc7b55e47a18d3ccb5e67",
    name: "Keystone",
    timeZone: DENVER,
    cams: [
      snowcom("Snow Stake", "KeySnowStake.jpg"),
      brownrice("Dercum Mountain", "keystonedercum"),
      brownrice("North Peak", "keystonenorthpeak"),
      brownrice("Bergman", "keystonebergman"),
      brownrice("River Run", "keystoneriverrun"),
      brownrice("Lakeside Village", "keystonelakeside"),
    ],
  },
  {
    resortId: "ac774efde21231d04a2cd3a7b6cfd380dfcb4bef",
    name: "Killington",
    timeZone: NEW_YORK,
    cams: [
      roundshot("K-1 Lodge 360°", "2017", "https://killington.roundshot.com/baselodge/"),
      hdrelay("Snowshed Adventure Center", "cam_snowshed_adventure_center_1789055086968"),
    ],
  },
  {
    resortId: "84db66751dfc13969441d94cb66617193fe7407d",
    name: "Loon Mountain",
    timeZone: NEW_YORK,
    cams: [
      camstreamer("Loon Peak", "embed/bTSkwcDROmit07OwYenalyn76w0ZIKVlrQ3JZPH6"),
      camstreamer("Kancamagus 8 Summit", "embed/pT2GSoPJBxfoe17DiOboezYqHQDEPwI1kDSxv8YE"),
      camstreamer("Octagon Base Area", "embed/X7HniLhNVdyPPKjIekCVxCZ762RvnqAxefwhNpWJ"),
      camstreamer("Camp III", "embed/5X9Lxz1XA0W43tjhaLj5UuXTLOY9yJMQlolyV54Q"),
    ],
  },
  {
    resortId: "952dd7481a7a4aa784a4c61a385afa70238836a3",
    name: "Lutsen Mountains",
    timeZone: CHICAGO,
    cams: [roundshot("360° Panorama", "823", "https://lutsen.roundshot.com/")],
  },
  {
    resortId: "df0ebcea3daf2a4ad2c46e99f043d37d57cf1b9b",
    name: "Mt. Bachelor",
    timeZone: LOS_ANGELES,
    cams: [
      camstreamer("Snow Stake", "embed/yjcHJseJyObWi2YvoWLlmU8inSaI5aY19Jq6Hcoz"),
      camstreamer("Cloudchaser", "embed/7WfyGuaHvti06WYRCx5L1XdgpKWyxHqN0iaDpKR4"),
      camstreamer("Mid Mountain", "embed/UrNT6OriCimffScyTuLZhqgCZAtHSsjHZrgotFNU"),
      camstreamer("West Village", "embed/DLoqOovRBFnfOOFf4IvCAvcOfbto7a1486YEifHP"),
      youtube("Sunrise", "qWKldmEMpbo"),
    ],
  },
  {
    resortId: "13b3d7f0eedbbdcdfc35e91a0bd55523e2d448ad",
    name: "Schweitzer",
    timeZone: LOS_ANGELES,
    cams: [
      roundshot("Sky House 360°", "792", "https://schweitzer.roundshot.com/skyhouse"),
      youtube("The Village", "aanmce5KMZI"),
      youtube("Basin Express", "7INfYvwClC0"),
      youtube("Lakeview Triple", "7vfVVc9AhcQ"),
      youtube("Colburn Triple", "6-8KuVdZJWA"),
      youtube("Rowdy Grouse", "Y3LI7eFJ6wo"),
      youtube("Outback", "B6k3gfxXxLc"),
    ],
  },
  {
    resortId: "3c02f21915683b910d389339bda960dc05e18314",
    name: "Snowbird",
    timeZone: DENVER,
    cams: [
      hdrelayFrames("Snowstake", "8611e276-7ee5-42c0-b8cd-d9e1890e1cd4"),
      hdrelayFrames("Peruvian Gulch", "544432bd-3910-4888-aa9f-14b6f51a7eb5"),
      hdrelayFrames("Mineral Basin", "5780754f-8da1-4223-ab8a-6755d84cbc10"),
      hdrelayFrames("Little Cloud", "db2a69c5-66e9-4c48-a713-919eaf191fc1"),
    ],
  },
  {
    resortId: "b40e925163e2330550f940711b8571409fafb3a4",
    name: "Solitude",
    timeZone: DENVER,
    cams: [
      youtube("Snowstake", "lkEM6EC8NVA"),
      youtube("Honeycomb Canyon", "ta-4QZbfMXc"),
      youtube("Sunshine Bowl", "Lnznapxh2xM"),
      youtube("Powderhorn", "xNER0JHrqLg"),
      youtube("Powderhorn II Lift Line", "yeoBog_kSzc"),
      youtube("Eagle Express Lift Line", "oWaG8txpW1c"),
      youtube("Apex Express and Sunrise Lift Lines", "l2X9DlRzX54"),
      youtube("Link Lift Line", "Yx3QmuKfwjY"),
      youtube("Moonbeam Lift Line", "NSiItCGabfo"),
      youtube("Moonbeam Parking Lot", "k5Lg7GsnMRs"),
    ],
  },
  {
    resortId: "51088afbd7eaf31cf6e677c0b2b6e3ca621754ba",
    name: "Sugarbush",
    timeZone: NEW_YORK,
    cams: [
      youtube("Heaven's Gate Snow Stake", "gWPiruOopeE"),
      youtube("Heaven's Gate Scenic", "F5m1Ac9ZvKc"),
      youtube("Allyn's Lodge Snow Stake", "2Kjx9cnxRXA"),
      camstreamer("Allyn's Lodge Scenic", "embed/bTcqcQsmHOENtNR6r5bshdLwLcYV2abBDZPN5tYd"),
      youtube("Gate House Plaza", "jhCh3dsEv-M"),
    ],
  },
  {
    resortId: "ba6f009c039cdf1008684fbf790a3fef14ec068a",
    name: "Sugarloaf",
    timeZone: NEW_YORK,
    cams: [
      camstreamer("Top of Skyline", "embed/lXf9waWm3XTkS8xgDkTe009bvfhcbPUTxi8vo5Av"),
      camstreamer("Bullwinkle's", "embed/DSIekuLO317O8POxXlp7VMJJptZNwLM5o2DMnpdV"),
      camstreamer("Narrow Gauge", "embed/zho5hPiyYcvKA4Gl4Rel41VIxtAFoXFz7JweN8b4"),
      camstreamer("The Beach", "embed/WKeX4tvgmio4g0yNJMCKZMHyGsnPirY5rE4RjXT7"),
    ],
  },
  {
    resortId: "54bceeb62ccd2209e50b8dc7e06b8daa1727ce34",
    name: "Sunday River",
    timeZone: NEW_YORK,
    cams: [
      camstreamer("Jordan 8 View", "embed/5E5cm1GcEmg4mHouq71k87o1ZBylgtWDXYty75WX"),
      camstreamer("Peak Lodge View", "embed/90620e22cfc5c13/S-46290"),
      youtube("Golf Course View", "Hstis9bupws"),
    ],
  },
  {
    resortId: "c036edc54d4fe7d4c6f93de5b9f3dcaff34a5a64",
    name: "Telluride",
    timeZone: DENVER,
    cams: [roundshot("360° Panorama", "983", "https://tellurideskiresort.roundshot.com/")],
  },
  {
    resortId: "2a705bd15a0e60ecbbe207d722af6c535877dd97",
    name: "Alpental",
    timeZone: LOS_ANGELES,
    cams: [...SNOQUALMIE_ALPENTAL, ...SNOQUALMIE_SUMMIT],
  },
  {
    resortId: "fae4cdfb0e122f193cfa28cbf8b1fc533ad7f976",
    name: "Summit at Snoqualmie",
    timeZone: LOS_ANGELES,
    cams: [...SNOQUALMIE_SUMMIT, ...SNOQUALMIE_ALPENTAL],
  },
  {
    resortId: "eac3283b22abc1d56081b11e2c4867209961f982",
    name: "Winter Park",
    timeZone: DENVER,
    cams: [
      camstreamer("Snow Stake", "embed/mXhcYGDptt4PPiSEJVwxPNmUZjj1CNAjSkrBdj3s"),
      camstreamer("Base", "embed/c909b9be0f94f0d/S-50783"),
      camstreamer("Lunch Rock", "embed/FkuQtJjEJaLOpalZiTsiVrZUw5IG3fCjMS3Vcc8h"),
      camstreamer("Snoasis", "embed/e6H5OSc0NDBQR7KCR0zZnKCV0qqX1YF1b8egwy8x"),
      camstreamer("Tubing Hill", "embed/8v334V7UDYwodQScLzh63Y6BaqoAQNmj5qhEjsjF"),
    ],
  },
];

export function webcamFeed(resortId: string): WebcamFeed | null {
  return WEBCAM_FEEDS.find((f) => f.resortId === resortId) ?? null;
}
