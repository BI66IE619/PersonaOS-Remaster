/**
 * Weather, for the Home card.
 *
 * Open-Meteo is the source: free, no key, no signup, and it returns the hourly
 * apparent temperature that makes "cold at 8am, hot by 3pm" sayable. Everything is
 * requested in Fahrenheit and miles per hour, which is what the card shows. The
 * dressing advice is the model's (see /api/weather/advice), but the forecast shape,
 * the location and the fallback sentence are local, so the card still works when
 * the model is unavailable.
 */

export type WeatherLocation = { name: string; lat: number; lon: number };

export type PeriodKey = "morning" | "midday" | "afternoon" | "evening";

export type WeatherPeriod = {
  key: PeriodKey;
  label: string;
  /** Apparent temperature, °F. */
  temp: number;
  rainPct: number;
  code: number;
};

export type WeatherSummary = {
  location: string;
  date: string;
  condition: string;
  /** Actual air temperature, °F — what a weather site shows. */
  current: number;
  /** Feels-like, °F — shown as a note when it differs from the actual. */
  feels: number;
  high: number;
  low: number;
  rainPct: number;
  /** Wind, mph. */
  wind: number;
  uv: number;
  periods: WeatherPeriod[];
};

const LOCATION_KEY = "personaos:weather-location";
const ADVICE_KEY = "personaos:weather-advice";

/** WMO weather codes, collapsed to the handful of words worth showing. */
export function describeCode(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 51 && code <= 57) return "Drizzle";
  if (code >= 61 && code <= 67) return "Rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 80 && code <= 82) return "Showers";
  if (code === 85 || code === 86) return "Snow showers";
  if (code >= 95) return "Thunderstorm";
  return "Cloudy";
}

/** The hour, on the forecast's own local clock, each period is read at. */
const PERIODS: { key: PeriodKey; label: string; hour: number }[] = [
  { key: "morning", label: "Morning", hour: 8 },
  { key: "midday", label: "Midday", hour: 12 },
  { key: "afternoon", label: "Afternoon", hour: 15 },
  { key: "evening", label: "Evening", hour: 18 },
];

type OpenMeteo = {
  current?: Record<string, number>;
  hourly?: {
    time?: string[];
    temperature_2m?: number[];
    apparent_temperature?: number[];
    precipitation_probability?: number[];
    weather_code?: number[];
  };
  daily?: {
    time?: string[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    weather_code?: number[];
    precipitation_probability_max?: number[];
    uv_index_max?: number[];
  };
};

const num = (v: unknown, fallback = 0): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;

/** Fetch and flatten today's forecast. Throws on anything unusable. */
export async function fetchWeather(loc: WeatherLocation): Promise<WeatherSummary> {
  const params = new URLSearchParams({
    latitude: String(loc.lat),
    longitude: String(loc.lon),
    current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
    hourly: "temperature_2m,apparent_temperature,precipitation_probability,weather_code",
    daily:
      "temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max,uv_index_max",
    temperature_unit: "fahrenheit",
    wind_speed_unit: "mph",
    timezone: "auto",
    forecast_days: "1",
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params.toString()}`);
  if (!res.ok) throw new Error("The forecast could not be reached.");
  const data = (await res.json()) as OpenMeteo;

  const daily = data.daily ?? {};
  const date = daily.time?.[0];
  if (!date) throw new Error("The forecast came back empty.");

  const hourly = data.hourly ?? {};
  const times = hourly.time ?? [];
  const at = (hour: number, arr?: number[]): number => {
    const target = `${date}T${String(hour).padStart(2, "0")}:00`;
    const i = times.indexOf(target);
    return num(i >= 0 ? arr?.[i] : undefined, 0);
  };

  const periods: WeatherPeriod[] = PERIODS.map((p) => ({
    key: p.key,
    label: p.label,
    temp: Math.round(at(p.hour, hourly.temperature_2m)),
    rainPct: Math.round(at(p.hour, hourly.precipitation_probability)),
    code: at(p.hour, hourly.weather_code),
  }));

  const current = Math.round(num(data.current?.temperature_2m));
  const feels = Math.round(num(data.current?.apparent_temperature, current));
  const code = num(data.current?.weather_code ?? daily.weather_code?.[0]);

  return {
    location: loc.name,
    date,
    condition: describeCode(code),
    current,
    feels,
    high: Math.round(num(daily.temperature_2m_max?.[0], current)),
    low: Math.round(num(daily.temperature_2m_min?.[0], current)),
    rainPct: Math.round(num(daily.precipitation_probability_max?.[0])),
    wind: Math.round(num(data.current?.wind_speed_10m)),
    uv: Math.round(num(daily.uv_index_max?.[0])),
    periods,
  };
}

/** Resolve a city name to a place. Null when nothing matches. */
export async function geocode(query: string): Promise<WeatherLocation | null> {
  const q = query.trim();
  if (!q) return null;
  const res = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=en&format=json`,
  );
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as
    | { results?: { name?: string; admin1?: string; latitude?: number; longitude?: number }[] }
    | null;
  const hit = data?.results?.[0];
  if (!hit || typeof hit.latitude !== "number" || typeof hit.longitude !== "number") return null;
  return {
    name: [hit.name, hit.admin1].filter(Boolean).join(", ") || q,
    lat: hit.latitude,
    lon: hit.longitude,
  };
}

/** Ask the browser/phone for a position. Rejects if denied or unavailable. */
export function currentPosition(): Promise<WeatherLocation> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Location is not available on this device."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({ name: "My location", lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () => reject(new Error("Location permission was not given.")),
      { timeout: 10_000, maximumAge: 600_000 },
    );
  });
}

export function loadLocation(): WeatherLocation | null {
  try {
    const raw = localStorage.getItem(LOCATION_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<WeatherLocation>;
    if (typeof o.lat !== "number" || typeof o.lon !== "number" || !o.name) return null;
    return { name: String(o.name), lat: o.lat, lon: o.lon };
  } catch {
    return null;
  }
}

export function saveLocation(loc: WeatherLocation): void {
  try {
    localStorage.setItem(LOCATION_KEY, JSON.stringify(loc));
  } catch {
    /* private mode; the forecast just won't persist the location */
  }
}

/** A cheap key so advice is fetched once a day per place, not on every render. */
function adviceKey(s: WeatherSummary): string {
  return `${s.date}|${s.location}|${s.high}|${s.low}|${Math.round(s.periods[0]?.temp ?? 0)}`;
}

export function loadAdvice(s: WeatherSummary): string | null {
  try {
    const raw = localStorage.getItem(ADVICE_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as { key?: string; advice?: string };
    return o.key === adviceKey(s) && typeof o.advice === "string" ? o.advice : null;
  } catch {
    return null;
  }
}

export function saveAdvice(s: WeatherSummary, advice: string): void {
  try {
    localStorage.setItem(ADVICE_KEY, JSON.stringify({ key: adviceKey(s), advice }));
  } catch {
    /* as above */
  }
}

/**
 * The dressing sentence without the model, so the card is never blank.
 *
 * Reads the same numbers the model would: the morning-to-afternoon swing first,
 * then rain, then sun. Thresholds are in Fahrenheit — a 14° swing, a warm 78°, a
 * cold 45° morning.
 */
export function fallbackAdvice(s: WeatherSummary): string {
  const period = (k: PeriodKey) => s.periods.find((p) => p.key === k)?.temp;
  const morning = period("morning") ?? s.low;
  const afternoon = period("afternoon") ?? s.high;
  const swing = afternoon - morning;

  let lead: string;
  if (swing >= 14) {
    lead = `It starts around ${morning}°F and climbs to ${afternoon}°F — dress in layers you can shed`;
  } else if (afternoon >= 78) {
    lead = `${afternoon}°F and warm — light, breathable clothes`;
  } else if (morning <= 45) {
    lead = `${morning}°F in the morning — a warm jacket over a jumper`;
  } else {
    lead = `Around ${afternoon}°F — a light layer should do`;
  }

  const tail: string[] = [];
  if (s.rainPct >= 40) tail.push("take something waterproof");
  if (s.uv >= 6) tail.push("and wear sunscreen, the UV is high");
  return tail.length ? `${lead}; ${tail.join(", ")}.` : `${lead}.`;
}
