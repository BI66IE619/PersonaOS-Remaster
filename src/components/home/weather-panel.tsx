"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  MapPin,
  Sun,
  Wind,
} from "lucide-react";
import {
  currentPosition,
  fallbackAdvice,
  fetchWeather,
  geocode,
  loadAdvice,
  loadLocation,
  saveAdvice,
  saveLocation,
  type WeatherLocation,
  type WeatherSummary,
} from "@/lib/weather";

function WeatherGlyph({
  code,
  size = 16,
  className,
}: {
  code: number;
  size?: number;
  className?: string;
}) {
  const props = { size, strokeWidth: 1.9, className, "aria-hidden": true } as const;
  if (code === 0) return <Sun {...props} />;
  if (code <= 2) return <CloudSun {...props} />;
  if (code === 3) return <Cloud {...props} />;
  if (code === 45 || code === 48) return <CloudFog {...props} />;
  if (code >= 51 && code <= 57) return <CloudDrizzle {...props} />;
  if (code >= 61 && code <= 67) return <CloudRain {...props} />;
  if (code >= 71 && code <= 77) return <CloudSnow {...props} />;
  if (code >= 80 && code <= 82) return <CloudRain {...props} />;
  if (code === 85 || code === 86) return <CloudSnow {...props} />;
  if (code >= 95) return <CloudLightning {...props} />;
  return <Cloud {...props} />;
}

type Phase = "setup" | "loading" | "ready" | "error";

/**
 * Weather and a dressing tip for the day.
 *
 * Location is per device (localStorage), because a laptop and a phone are not
 * always in the same place; a city picker is the reliable path and "use my
 * location" is offered when the browser will give coordinates. The advice is the
 * model's, cached for the day per place, with the rule-based sentence underneath
 * so the card is never blank.
 */
export function WeatherPanel() {
  const [phase, setPhase] = useState<Phase>("setup");
  const [loc, setLoc] = useState<WeatherLocation | null>(null);
  const [summary, setSummary] = useState<WeatherSummary | null>(null);
  const [advice, setAdvice] = useState("");
  const [city, setCity] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (place: WeatherLocation) => {
    setLoc(place);
    setPhase("loading");
    setError(null);
    try {
      const next = await fetchWeather(place);
      setSummary(next);
      const cached = loadAdvice(next);
      if (cached) {
        setAdvice(cached);
      } else {
        const local = fallbackAdvice(next);
        setAdvice(local);
        try {
          const res = await fetch("/api/weather/advice", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(next),
          });
          const body = (await res.json().catch(() => null)) as { advice?: string } | null;
          if (body?.advice) {
            setAdvice(body.advice);
            saveAdvice(next, body.advice);
          }
        } catch {
          /* keep the rule-based sentence */
        }
      }
      setPhase("ready");
    } catch {
      setPhase("error");
      setError("Could not load the forecast. Check your connection and try again.");
    }
  }, []);

  useEffect(() => {
    const saved = loadLocation();
    if (!saved) return;
    /* Deferred a tick: reading the saved location on mount is the intent, but its
       fetch sets state, so it is kept out of the effect's synchronous body. */
    const id = setTimeout(() => void load(saved), 0);
    return () => clearTimeout(id);
  }, [load]);

  const applyCity = async () => {
    const query = city.trim();
    if (!query) return;
    setBusy(true);
    setError(null);
    try {
      const place = await geocode(query);
      if (!place) {
        setError("Could not find that place. Try a city and country.");
        return;
      }
      saveLocation(place);
      setCity("");
      await load(place);
    } catch {
      setError("Could not look that place up.");
    } finally {
      setBusy(false);
    }
  };

  const locateMe = async () => {
    setBusy(true);
    setError(null);
    try {
      const place = await currentPosition();
      saveLocation(place);
      setLoc(place);
      await load(place);
    } catch {
      setError("Location was not available. Type a city instead.");
    } finally {
      setBusy(false);
    }
  };

  if (phase === "setup") {
    return (
      <section className="panel p-5 lg:col-span-12">
        <span className="label-xs">Weather</span>
        <div className="mt-2 flex flex-wrap items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[0.06] text-ink-2">
            <MapPin size={16} strokeWidth={2} aria-hidden />
          </span>
          <p className="min-w-0 flex-1 text-sm text-ink-2">
            Set where you are and I&apos;ll tell you how to dress for today.
          </p>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={city}
            onChange={(e) => setCity(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void applyCity();
              }
            }}
            placeholder="City"
            aria-label="City"
            className="min-w-0 flex-1 rounded-lg border border-hairline bg-white/[0.07] px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus:border-[var(--color-accent)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void applyCity()}
            disabled={busy || !city.trim()}
            className="shrink-0 rounded-lg border border-hairline-strong bg-raised px-3.5 py-2 text-sm font-medium text-ink transition-colors hover:bg-inset disabled:opacity-40"
          >
            Set
          </button>
          <button
            type="button"
            onClick={() => void locateMe()}
            disabled={busy}
            className="shrink-0 rounded-lg px-2 py-2 text-[11px] text-ink-3 transition-colors hover:text-ink-2 disabled:opacity-40"
          >
            Use my location
          </button>
        </div>
        {error ? <p className="mt-2 text-[11px] text-[var(--color-low)]">{error}</p> : null}
      </section>
    );
  }

  if (phase === "error") {
    return (
      <section className="panel p-5 lg:col-span-12">
        <div className="flex items-center justify-between gap-3">
          <span className="label-xs">Weather</span>
          <button
            type="button"
            onClick={() => (loc ? void load(loc) : setPhase("setup"))}
            className="text-[11px] text-ink-3 transition-colors hover:text-ink-2"
          >
            Try again
          </button>
        </div>
        <p className="mt-3 text-sm text-ink-3">{error}</p>
      </section>
    );
  }

  if (phase === "loading" || !summary) {
    return (
      <section className="panel p-5 lg:col-span-12">
        <span className="label-xs">Weather</span>
        <p className="mt-3 text-sm text-ink-3">Checking the forecast…</p>
      </section>
    );
  }

  const morning = summary.periods[0]?.temp ?? summary.low;
  const afternoon = summary.periods[2]?.temp ?? summary.high;

  return (
    <section className="panel p-5 lg:col-span-12" aria-labelledby="weather-heading">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span id="weather-heading" className="label-xs">
            Weather
          </span>
          <div className="mt-2 flex items-center gap-3">
            <WeatherGlyph
              code={summary.periods[0]?.code ?? 0}
              size={26}
              className="shrink-0 text-ink-2"
            />
            <span className="num text-[30px] leading-none font-semibold tracking-tight">
              {summary.current}°
            </span>
            <span className="truncate text-sm text-ink-3">{summary.condition}</span>
          </div>
          <div className="num mt-1 flex items-center gap-1.5 text-[11px] text-ink-3">
            <MapPin size={11} strokeWidth={2} aria-hidden />
            <span className="truncate">{summary.location}</span>
            <span className="text-ink-3/70">·</span>
            <span>
              H {summary.high}° L {summary.low}°
            </span>
          </div>
          {Math.abs(summary.feels - summary.current) >= 3 ? (
            <div className="num mt-1 text-[11px] text-ink-3">Feels like {summary.feels}°</div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => {
            setCity("");
            setPhase("setup");
          }}
          className="shrink-0 text-[11px] text-ink-3 transition-colors hover:text-ink-2"
        >
          Change
        </button>
      </div>

      <div className="mt-4 grid grid-cols-4 gap-1.5 sm:gap-2">
        {summary.periods.map((p) => {
          return (
            <div key={p.key} className="tile px-1.5 py-2 text-center">
              <div className="text-[9px] tracking-wider text-ink-3 uppercase">{p.label}</div>
              <WeatherGlyph code={p.code} size={16} className="mx-auto mt-1.5 text-ink-2" />
              <div className="num mt-1 text-sm font-medium">{p.temp}°</div>
              <div className="num text-[9px] text-ink-3">{p.rainPct >= 20 ? `${p.rainPct}%` : "—"}</div>
            </div>
          );
        })}
      </div>

      <div className="num mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-3">
        <span className="flex items-center gap-1">
          <Droplets size={12} strokeWidth={2} aria-hidden /> {summary.rainPct}%
        </span>
        <span className="flex items-center gap-1">
          <Wind size={12} strokeWidth={2} aria-hidden /> {summary.wind} mph
        </span>
        {summary.uv > 0 ? <span>UV {summary.uv}</span> : null}
        {Math.abs(afternoon - morning) >= 8 ? (
          <span className="text-ink-2">
            {morning}° → {afternoon}°
          </span>
        ) : null}
      </div>

      <div className="mt-4 tile p-3.5">
        <div className="label-xs">What to wear</div>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{advice}</p>
      </div>
    </section>
  );
}
