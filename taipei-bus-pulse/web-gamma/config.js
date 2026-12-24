// Runtime configuration for the map.
// API_BASE: URL of a running `tbp serve` (e.g. "https://bus.example.org"). An empty string
// means "same origin" when the page is served by `tbp serve`.
// DATA_MODE:
//   "api"    – always use the API at API_BASE
//   "direct" – read the open-data feeds straight from tcgbusfs (no server needed; used on
//              GitHub Pages when no API is configured)
//   "auto"   – try the API's /health first, fall back to "direct"
export const API_BASE = "";
export const DATA_MODE = "auto";
