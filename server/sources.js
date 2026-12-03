// Everything the server pulls from lives here. Edit freely.
const gn = (q) =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`;

export const NEWS_FEEDS = [
  { name: "Google News", url: gn("Bengaluru when:2d") },
  { name: "The Hindu", url: "https://www.thehindu.com/news/cities/bangalore/feeder/default.rss" },
  { name: "Times of India", url: "https://timesofindia.indiatimes.com/rssfeeds/-2128833038.cms" },
];

export const TRAFFIC_FEEDS = [
  { name: "Traffic advisories", url: gn("Bengaluru traffic advisory OR diversion OR road closure when:3d") },
  { name: "Traffic police", url: gn("Bengaluru Traffic Police when:2d") },
];

// Curated Bengaluru events, refreshed 3 Dec 2026 from organizer and news pages.
// The server hides an event once it has ended (endAt) or its registrationDeadline has passed,
// so old entries disappear on their own, but new ones must be added here by hand.
// Use lat: null, lon: null when the venue location is not known (the app then shows "Location TBA"
// instead of a made-up distance). Always set a real endAt; events without one would be hidden after they start.
export const EVENTS = [
  {
    id: "bengaluru-jatre-2026", title: "Bengaluru Jatre: 10-day city festival",
    category: "Arts & culture", startAt: "2026-12-04T11:00:00+05:30", endAt: "2026-12-13T21:00:00+05:30",
    venue: "Brigade Road, MG Road & venues citywide", area: "Central Bengaluru", lat: 12.9756, lon: 77.6068,
    registration: "https://www.deccanherald.com/india/karnataka/bengaluru/gba-to-host-10-day-bengaluru-jatre-across-200-venues-4229019", registrationLabel: "Festival details",
    registrationNote: "200+ free cultural programmes; closing show at Manekshaw Parade Grounds on 13 Dec.", price: "Mostly free",
  },
  {
    id: "phoenix-festival-vijay-prakash-2026", title: "Phoenix Festival with Vijay Prakash",
    category: "Music", startAt: "2026-12-05T17:00:00+05:30", endAt: "2026-12-05T22:00:00+05:30",
    venue: "Phoenix Mall of Asia", area: "Yelahanka", lat: 13.0780, lon: 77.5880,
    registration: "https://allevents.in/bangalore/festival", registrationLabel: "Event listing",
    registrationNote: "Start time approximate; confirm on the listing.", price: "Check event page",
  },
  {
    id: "observabilitycon-bengaluru-2026", title: "ObservabilityCON on the Road",
    category: "Technology", startAt: "2026-12-08T09:00:00+05:30", endAt: "2026-12-08T18:00:00+05:30",
    venue: "Conrad Bengaluru", area: "Ulsoor", lat: 12.9830, lon: 77.6200,
    registration: "https://grafana.com/events/observabilitycon-on-the-road/bengaluru/", registrationLabel: "Register",
    price: "Check event page",
  },
  {
    id: "bengaluru-book-fair-2026", title: "Bengaluru Book Fair",
    category: "Arts & culture", startAt: "2026-12-11T10:00:00+05:30", endAt: "2026-12-13T20:00:00+05:30",
    venue: "Venue to be announced", area: "Bengaluru", lat: null, lon: null,
    registration: "https://www.deccanherald.com/india/karnataka/bengaluru/gba-to-host-10-day-bengaluru-jatre-across-200-venues-4229019", registrationLabel: "Festival details",
    registrationNote: "Part of Bengaluru Jatre; venue not yet announced.", price: "Check event page",
  },
  {
    id: "times-bengaluru-marathon-2026", title: "Times Internet Bengaluru Marathon 2026",
    category: "Sports & fitness", startAt: "2026-12-13T06:00:00+05:30", endAt: "2026-12-13T13:00:00+05:30",
    venue: "Bengaluru (check route and start point)", area: "Bengaluru", lat: null, lon: null,
    registration: "https://allevents.in/bangalore/times-internet-bengaluru-marathon-2026/200030436616504", registrationLabel: "Event listing",
    price: "Check event page",
  },
  {
    id: "four-seasons-christmas-market-2026", title: "Christmas Market at The Lounge",
    category: "Food & festive", startAt: "2026-12-15T10:00:00+05:30", endAt: "2026-12-31T22:00:00+05:30",
    venue: "Four Seasons Hotel Bengaluru", area: "Bellary Road", lat: 13.0000, lon: 77.5897,
    registration: "https://press.fourseasons.com/bengaluru/hotel-news/2026/festive-season", registrationLabel: "Festive calendar",
    price: "Check event page",
  },
  {
    id: "yuvan-shankar-raja-2026", title: "Yuvan Shankar Raja Live in Bengaluru",
    category: "Music", startAt: "2026-12-05T17:00:00+05:30", endAt: "2026-12-05T22:30:00+05:30",
    venue: "NICE Grounds, Madavara", area: "Madavara (Tumkur Road)", lat: 13.0690, lon: 77.4780,
    registration: "https://allevents.in/bangalore/music", registrationLabel: "Event listing",
    registrationNote: "Start time approximate; confirm on the listing.", price: "Tickets on listing",
  },
  {
    id: "iimb-bengaluru-jatre-2026", title: "Bengaluru Jatre at IIM Bangalore",
    category: "Arts & culture", startAt: "2026-12-11T10:00:00+05:30", endAt: "2026-12-12T21:00:00+05:30",
    venue: "IIM Bangalore", area: "Bannerghatta Road", lat: 12.8946, lon: 77.6009,
    registration: "https://digest.iimb.ac.in/2026/11/iim-bangalore-to-bring-the-citys-soul-to-life-with-bengaluru-jatre-2026-on-11-12-december-2026/", registrationLabel: "Event details",
    registrationNote: "Times approximate; see the IIMB announcement.", price: "Check event page",
  },
  {
    id: "tedx-tenbroeck-2026", title: "TEDx Tenbroeck Academy",
    category: "Talks & community", startAt: "2026-12-16T09:00:00+05:30", endAt: "2026-12-16T18:00:00+05:30",
    venue: "Tenbroeck Academy", area: "Bengaluru", lat: null, lon: null,
    registration: "https://www.ted.com/tedx/events/68852", registrationLabel: "Event details",
    registrationNote: "Open to the public; times approximate.", price: "Check event page",
  },
  {
    id: "four-seasons-christmas-brunch-2026", title: "Christmas Day Brunch at CUR8",
    category: "Food & festive", startAt: "2026-12-25T12:30:00+05:30", endAt: "2026-12-25T16:00:00+05:30",
    venue: "CUR8, Four Seasons Hotel Bengaluru", area: "Bellary Road", lat: 13.0000, lon: 77.5897,
    registration: "https://press.fourseasons.com/bengaluru/hotel-news/2026/festive-season", registrationLabel: "Festive calendar",
    registrationNote: "Live band, kids' activities and Santa; times approximate.", price: "Paid",
  },
  {
    id: "four-seasons-nye-2026", title: "White Wonderland: New Year’s Eve Dinner",
    category: "Food & festive", startAt: "2026-12-31T19:30:00+05:30", endAt: "2026-12-31T23:59:00+05:30",
    venue: "Copitas, Four Seasons Hotel Bengaluru", area: "Bellary Road", lat: 13.0000, lon: 77.5897,
    registration: "https://press.fourseasons.com/bengaluru/hotel-news/2026/festive-season", registrationLabel: "Festive calendar",
    registrationNote: "All-white rooftop celebration; times approximate.", price: "Paid",
  },
];

export const CITY = { lat: 12.9716, lon: 77.5946 };

// Bengaluru FM stations played directly in the website audio player.
// Optionally add a station's verified audio stream URL as `stream` to prefer it over directory results.
export const BENGALURU_RADIO = [
  { name: "Radio City", freq: "91.1", match: ["radio city", "radiocity", "91.1 radio city"] },
  { name: "Radio Mirchi", freq: "98.3", match: ["mirchi", "radio mirchi", "mirchi 98.3"] },
  { name: "Red FM", freq: "93.5", match: ["red fm", "redfm", "93.5 red"] },
  { name: "BIG FM", freq: "92.7", match: ["big fm", "bigfm", "big 92.7"] },
  { name: "Fever 104", freq: "104.0", match: ["fever", "fever fm", "fever 104", "104 fever"] },
  { name: "Radio Indigo", freq: "91.9", match: ["indigo", "radio indigo", "indigo 91.9", "91.9 indigo"] },
  { name: "AIR FM Rainbow", freq: "101.3", match: ["rainbow", "air fm", "akashvani", "vividh bharati", "air bengaluru", "air bangalore"] },
];

// Known long-running closures (from news reports, Oct 2026). Update as they change.
export const KNOWN_CLOSURES = [
  { road: "Race Course Road", until: "about 4 Dec 2026", note: "closed for white-topping and utility work" },
  { road: "Basavanagara Main Road", until: "about 30 Oct 2026", note: "diverted for canal bridge work" },
];

// Areas offered in the weather picker (approximate centre points).
export const AREAS = [
  { name: "City centre (Majestic)", lat: 12.9767, lon: 77.5713 },
  { name: "Banashankari", lat: 12.9255, lon: 77.5468 },
  { name: "Bellandur", lat: 12.9304, lon: 77.6784 },
  { name: "Electronic City", lat: 12.8452, lon: 77.6602 },
  { name: "Hebbal", lat: 13.0358, lon: 77.5970 },
  { name: "HSR Layout", lat: 12.9116, lon: 77.6389 },
  { name: "Indiranagar", lat: 12.9784, lon: 77.6408 },
  { name: "Jayanagar", lat: 12.9250, lon: 77.5938 },
  { name: "JP Nagar", lat: 12.9063, lon: 77.5857 },
  { name: "Kempegowda Airport", lat: 13.1989, lon: 77.7068 },
  { name: "Kengeri", lat: 12.9077, lon: 77.4838 },
  { name: "Koramangala", lat: 12.9352, lon: 77.6245 },
  { name: "KR Puram", lat: 13.0075, lon: 77.6960 },
  { name: "Malleshwaram", lat: 13.0035, lon: 77.5710 },
  { name: "Marathahalli", lat: 12.9569, lon: 77.7011 },
  { name: "Peenya", lat: 13.0285, lon: 77.5197 },
  { name: "Silk Board", lat: 12.9177, lon: 77.6233 },
  { name: "Whitefield", lat: 12.9698, lon: 77.7500 },
  { name: "Yelahanka", lat: 13.1007, lon: 77.5963 },
];
