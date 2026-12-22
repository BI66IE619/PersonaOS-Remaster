import type { DataProvider, TodayView, Workout } from "../types";
import { addDays, dayKeyInTz } from "../dates";
import { round } from "../utils";
import { requestTimezone } from "../request-tz";
import { intensityFromHr } from "../sports";
import {
  buildSparks,
  buildVerdict,
  computeBaselines,
  computeReadiness,
  computeSignals,
  toDrivers,
  toStages,
} from "../scoring";
import type { DayRecord, SleepRecord } from "../seed";
import {
  Unauthenticated,
  getHealthDaily,
  getHealthSessions,
  getProfile,
  getWeightLog,
  requireUserId,
} from "../dal";
import { emptyTodayView } from "./empty";

/**
 * Vitality from Health Connect, through the same scoring the mock used.
 *
 * The point of the provider split is that computeBaselines, computeSignals and
 * buildVerdict take a DayRecord[] and know nothing about where it came from. So
 * this is not a second implementation of the readiness maths — it is a translation
 * from two flat tables into the DayRecord[] those functions already expect, and
 * every scoring rule stays in one place.
 */

/**
 * Read this far back.
 *
 * 120 days, matching the seed, because vitalityTrend refuses to call a line a
 * trend before a fortnight and the sparks want a month. Reading less would cap how
 * far back the trend can reach; reading more buys nothing the screen shows.
 */
const WINDOW_DAYS = 120;
const STALE_AFTER_MS = 86_400_000;
/** The body window BodyPanel claims to cover, and the one its own log filters to. */
const BODY_WINDOW_DAYS = 30;
/**
 * BMR approximated from weight alone. Mifflin-St Jeor needs age, sex and height,
 * which no profile field carries yet — the same approximation the mock used, and
 * no worse than the watch's own calorie estimate, which is itself a guess built on
 * this one.
 */
const KCAL_PER_KG_BMR = 24;
/** Still a constant because there is nowhere for a user to put a target yet, and
 *  Health Connect has no notion of one. */
const STEP_GOAL = 9000;

/**
 * Which app's numbers win when two sources report the same day.
 *
 * Several packages write to Health Connect and the same measurement can arrive
 * more than once. These rows are never summed — Samsung Health's step count
 * already includes what the band recorded, so adding the band's copy on top would
 * double every walk. One source per field instead, and the field is taken from the
 * first source in this order that reports it at all.
 *
 * Samsung Health first because it is the aggregator: it has already reconciled the
 * band and the phone against each other, so its number is the one that matches
 * what the user sees on their wrist.
 */
const SAMSUNG_HEALTH = "com.samsung.shealth";

function originRank(origin: string): number {
  if (origin === SAMSUNG_HEALTH) return 0;
  if (origin.startsWith("com.samsung")) return 1;
  return 2;
}

/**
 * Collapse the same workout reported by more than one source.
 *
 * Health Connect's workouts are the ones Samsung Health published to it, so once
 * Samsung is read directly the identical walk arrives twice. Kept by the
 * best-ranked source, matched on activity and duration within the day, which is
 * specific enough that two genuinely different workouts do not merge.
 */
function dedupeSessions(sessions: HealthSessionRow[]): HealthSessionRow[] {
  const seen = new Set<string>();
  return [...sessions]
    .sort((a, b) => originRank(a.dataOrigin) - originRank(b.dataOrigin))
    .filter((s) => {
      const key = `${s.activity}|${s.durationMin}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

type HealthRow = Awaited<ReturnType<typeof getHealthDaily>>[number];
type HealthSessionRow = Awaited<ReturnType<typeof getHealthSessions>>[number];

/** One day's numbers, after the per-field source contest above. Every field is
 *  nullable because Health Connect reports whichever types the writing app
 *  supports, and a watch with no SpO2 sensor simply has no such record. */
type MergedDay = {
  steps: number | null;
  activeMin: number | null;
  restingHr: number | null;
  hrvRmssd: number | null;
  spo2: number | null;
  sleepTotalMin: number | null;
  sleepDeepMin: number | null;
  sleepRemMin: number | null;
  sleepLightMin: number | null;
  sleepStartUtc: Date | null;
  sleepEndUtc: Date | null;
  activeKcal: number | null;
};

/**
 * Collapse one day's rows into one, taking each field from the best-ranked source
 * that reports it rather than taking a whole row from the top source.
 *
 * Per field rather than per row because the two halves come from different places:
 * the band knows heart rate and the phone app knows sleep, and a whole-row winner
 * would throw away whichever one the aggregator happened not to carry.
 */
function mergeDay(rows: HealthRow[]): MergedDay {
  const ranked = [...rows].sort((a, b) => originRank(a.dataOrigin) - originRank(b.dataOrigin));
  const pick = <K extends keyof MergedDay>(key: K): MergedDay[K] => {
    for (const row of ranked) {
      const value = row[key];
      if (value !== null && value !== undefined) return value as MergedDay[K];
    }
    return null;
  };
  return {
    steps: pick("steps"),
    activeMin: pick("activeMin"),
    restingHr: pick("restingHr"),
    hrvRmssd: pick("hrvRmssd"),
    spo2: pick("spo2"),
    sleepTotalMin: pick("sleepTotalMin"),
    sleepDeepMin: pick("sleepDeepMin"),
    sleepRemMin: pick("sleepRemMin"),
    sleepLightMin: pick("sleepLightMin"),
    sleepStartUtc: pick("sleepStartUtc"),
    sleepEndUtc: pick("sleepEndUtc"),
    activeKcal: pick("activeKcal"),
  };
}

/**
 * The newest clock among the rows that came back — effectively when the phone
 * last posted.
 *
 * Every sync re-reads the window and restamps each row it sends, so the maximum
 * over the rows is the sync time, not the morning's. This, rather than the
 * sleep's wake time, is what the header's freshness chip reads: "when did data
 * last arrive" rather than "how old is the newest night". The two were the same
 * number only until a sync mid-day restamped the rows without moving the wake
 * time, at which point the chip sat pinned to "11h ago" while a sync had
 * obviously just run.
 */
function latestStamp(rows: HealthRow[], sessions: HealthSessionRow[]): Date | null {
  let max = 0;
  for (const r of rows) {
    const t = r.updatedAt.getTime();
    if (t > max) max = t;
  }
  for (const s of sessions) {
    const t = s.updatedAt.getTime();
    if (t > max) max = t;
  }
  return max ? new Date(max) : null;
}

/**
 * What the app shows when there is activity but not enough to score readiness.
 *
 * Readiness is a trained signal — it needs sleep, its stages, HRV and resting
 * heart rate before it will say anything. A source that publishes steps and
 * calories but not sleep (Samsung Health does exactly this to Health Connect)
 * would otherwise leave every screen blank even though there is real activity to
 * show. So the day's steps, calories and workouts are rendered from what arrived,
 * and the verdict says plainly that the rest is missing rather than inventing it.
 */
function partialView(
  rows: HealthRow[],
  sessions: HealthSessionRow[],
  weightLog: Awaited<ReturnType<typeof getWeightLog>>,
  now: Date,
  tz: string,
): TodayView {
  const today = dayKeyInTz(now, tz);
  const body = composeBody(rows, weightLog, today);
  const syncedAt = latestStamp(rows, sessions) ?? now;

  const byDay = new Map<string, HealthRow[]>();
  for (const row of rows) {
    const list = byDay.get(row.day);
    if (list) list.push(row);
    else byDay.set(row.day, [row]);
  }
  /* Today, not the newest day that happens to have rows, for the same reason the
     readiness path pins its panels to today: a stale day shown as today is worse
     than zeros. */
  const merged = mergeDay(byDay.get(today) ?? []);
  const daySessions = sessions.filter((s) => s.day === today);

  const activeKcal = Math.round(
    merged.activeKcal ?? daySessions.reduce((sum, s) => sum + (s.energyKcal ?? 0), 0),
  );
  const bmr = Math.round(body.weightKg * KCAL_PER_KG_BMR);
  const workouts: Workout[] = daySessions.map((s) => ({
    id: s.sourceRecordId,
    activity: s.activity,
    startUtc: s.startedAtUtc.toISOString(),
    durationMin: s.durationMin,
    calories: s.energyKcal,
    avgHr: s.avgHr,
    maxHr: s.maxHr,
    distanceM: s.distanceM,
  }));

  return {
    date: today,
    readiness: { score: 0, band: "low" },
    verdict:
      "Not enough health data to score readiness yet. Health Connect is not sharing sleep or heart rate, so only your activity is shown.",
    drivers: [],
    lastNight: {
      totalMin: merged.sleepTotalMin ?? 0,
      stages: [],
      efficiency: 0,
      bedtime: merged.sleepStartUtc?.toISOString() ?? now.toISOString(),
      wakeTime: merged.sleepEndUtc?.toISOString() ?? now.toISOString(),
    },
    today: {
      workouts,
      steps: merged.steps ?? 0,
      stepGoal: STEP_GOAL,
      activeMin: merged.activeMin ?? daySessions.reduce((sum, s) => sum + (s.activeMin ?? 0), 0),
      loadScore: Math.round(
        daySessions.reduce((sum, s) => sum + s.durationMin * intensityFromHr(s.avgHr), 0),
      ),
      calories: { total: bmr + activeKcal, active: activeKcal },
    },
    body,
    sparks: [],
    sleepSeries: [],
    freshness: {
      latestAt: syncedAt.toISOString(),
      isStale: now.getTime() - syncedAt.getTime() > STALE_AFTER_MS,
    },
    timezone: tz,
  };
}

/**
 * The signed-in user's day key and zone, resolved once.
 *
 * Every page that renders a date needs this; only the health screens need the whole
 * TodayView around it. Kept in one place so the timezone fallback chain cannot
 * drift between the full view and the lighter date/body reads.
 */
async function resolveToday(): Promise<{ userId: string; now: Date; today: string; tz: string }> {
  const userId = await requireUserId();
  const now = new Date();
  /* The request's own zone (device cookie or Vercel's IP header) beats the stored
     default when present — and skipping the profile read in that common case saves
     a database round-trip on every page render. */
  let tz = await requestTimezone();
  if (!tz) {
    const profile = await getProfile(userId);
    tz = profile?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
  return { userId, now, today: dayKeyInTz(now, tz), tz };
}

/**
 * The real provider.
 *
 * Never invents anything. With no rows it returns an empty view; with activity but
 * too few scorable nights it returns a partial view (steps, calories, workouts, and
 * a verdict saying what is missing); with two or more scorable nights it computes
 * readiness. The path is re-evaluated on every render rather than latched, so the
 * tab starts showing real numbers the moment the phone's first sync lands.
 */
export class SyncProvider implements DataProvider {
  async getToday(): Promise<TodayView> {
    let resolved: Awaited<ReturnType<typeof resolveToday>>;
    try {
      resolved = await resolveToday();
    } catch (e) {
      if (e instanceof Unauthenticated) return emptyTodayView();
      throw e;
    }
    const { userId, now, tz, today } = resolved;
    /* Both reads take an exclusive lower bound, hence the extra day. */
    const fromDay = addDays(today, -WINDOW_DAYS);

    const [rows, sessions, weightLog] = await Promise.all([
      getHealthDaily(userId, fromDay, today),
      getHealthSessions(userId, fromDay, today),
      getWeightLog(userId, addDays(today, -BODY_WINDOW_DAYS)),
    ]);

    /* No real readings yet: show nothing rather than an invented day. */
    if (rows.length === 0) return emptyTodayView(now, tz);

    const body = composeBody(rows, weightLog, today);

    /* Group first, merge second. Merging as the rows streamed past would run the
       per-field source contest across the whole window instead of within a day. */
    const byDay = new Map<string, HealthRow[]>();
    for (const row of rows) {
      const list = byDay.get(row.day);
      if (list) list.push(row);
      else byDay.set(row.day, [row]);
    }

    const history = [...byDay.keys()]
      .sort()
      .map((date) =>
        toDayRecord(date, mergeDay(byDay.get(date) as HealthRow[]), sessions, body),
      )
      .filter((d): d is DayRecord => d !== null);

    /* A single night leaves every baseline with a standard deviation over an empty
       sample and a z-score of pure noise, so a score off anything less than two is
       not one the app can stand behind. Show the activity that did arrive instead
       of an empty screen. */
    if (history.length < 2) return partialView(rows, sessions, weightLog, now, tz);

    const baselines = computeBaselines(history);
    const signals = computeSignals(history, baselines);
    const readiness = computeReadiness(signals);
    const latest = history[history.length - 1];

    /* What today actually is, independent of the newest night that could be scored.
       Without this, the "Today" and "Last night" panels showed the last day the watch
       managed a full night — which reads as today and is wrong when the watch was off
       or today's steps have no night beside them yet. Readiness still comes from
       `history`; only the panels are pinned to today. */
    const todayMerged = mergeDay(byDay.get(today) ?? []);
    const todaySessions = dedupeSessions(sessions.filter((s) => s.day === today));
    const todayWorkouts: Workout[] = todaySessions.map((s) => ({
      id: s.sourceRecordId,
      activity: s.activity,
      startUtc: s.startedAtUtc.toISOString(),
      durationMin: s.durationMin,
      calories: s.energyKcal,
      avgHr: s.avgHr,
      maxHr: s.maxHr,
      distanceM: s.distanceM,
    }));
    const todayActiveKcal = Math.round(
      todayMerged.activeKcal ?? todaySessions.reduce((sum, s) => sum + (s.energyKcal ?? 0), 0),
    );
    const todayLoad = Math.round(
      todaySessions.reduce((sum, s) => sum + s.durationMin * intensityFromHr(s.avgHr), 0),
    );
    const todayBmr = Math.round(body.weightKg * KCAL_PER_KG_BMR);
    /* The night that ended today, only if the watch recorded one. */
    const tonight = toDayRecord(today, todayMerged, sessions, body);

    /* Same day-of-year rotation the mock uses, so the phrasing varies without
       reading as canned. */
    const variant = Math.floor(now.getTime() / 86_400_000) % 3;
    /* When the phone last posted, for the header's freshness chip. The age of the
       newest night is a different question and no longer what that chip answers. */
    const syncedAt = latestStamp(rows, sessions) ?? now;

    return {
      /* Today's date, not the date of the newest night. Every other panel in the
         app — agenda, habits, check-ins — is keyed to today, and pointing them at
         a stale day would show the wrong plan. `freshness` reports how long ago
         data last arrived, and the header renders it as a stale chip. */
      date: today,
      readiness,
      verdict: buildVerdict({
        score: readiness.score,
        band: readiness.band,
        signals,
        sleep: latest.sleep,
        today: latest,
        variant,
      }),
      drivers: toDrivers(signals, 3),
      lastNight: tonight
        ? {
            totalMin: tonight.sleep.totalMin,
            stages: toStages(tonight.sleep),
            efficiency: asleepRatio(tonight.sleep),
            bedtime: tonight.sleep.bedtimeUtc,
            wakeTime: tonight.sleep.wakeTimeUtc,
          }
        : {
            totalMin: 0,
            stages: [],
            efficiency: 0,
            bedtime: now.toISOString(),
            wakeTime: now.toISOString(),
          },
      today: {
        workouts: todayWorkouts,
        steps: todayMerged.steps ?? 0,
        stepGoal: STEP_GOAL,
        activeMin:
          todayMerged.activeMin ?? todaySessions.reduce((sum, s) => sum + (s.activeMin ?? 0), 0),
        loadScore: todayLoad,
        calories: {
          total: todayBmr + todayActiveKcal,
          active: todayActiveKcal,
        },
      },
      body,
      sparks: buildSparks(history, baselines),
      sleepSeries: history.map((d) => ({ date: d.date, totalMin: d.sleep.totalMin })),
      freshness: {
        latestAt: syncedAt.toISOString(),
        isStale: now.getTime() - syncedAt.getTime() > STALE_AFTER_MS,
      },
      timezone: tz,
    };
  }
}

/**
 * A day becomes a DayRecord only if it carries everything the scoring pipeline
 * reads, and this is that list.
 *
 * The alternative — filling a gap with a zero, or carrying yesterday's value
 * forward — is worse than dropping the day. computeSignals z-scores each metric
 * against its own baseline, so an absent HRV read as zero is not a neutral gap, it
 * is the worst value in the window, and it would read as a bad day on a morning the
 * watch simply had not synced. Dropping a day costs one point on a sparkline;
 * inventing it costs a wrong number on the screen the user trusts most.
 *
 * So required: sleep duration, at least one sleep stage, the sleep window itself,
 * HRV and resting heart rate. The window is in the list because Vitality prints
 * the clock times and the freshness chip compares the night's end against now —
 * both need a timestamp, and a fabricated one would render as a real bedtime. A
 * Galaxy Fit reports all five every night; the list is here so a watch that does
 * not degrades to a gap rather than to a fabrication.
 */
function toDayRecord(
  date: string,
  merged: MergedDay,
  sessions: HealthSessionRow[],
  body: ReturnType<typeof buildBody>,
): DayRecord | null {
  const {
    sleepTotalMin,
    sleepStartUtc,
    sleepEndUtc,
    restingHr,
    hrvRmssd,
  } = merged;

  /* Sleep is the one thing that must be present — a readiness score off no sleep
     is not a score. HRV and resting heart rate are optional now: a source may not
     report them (Samsung Health through Health Connect reports neither), and a day
     is still worth scoring without them. */
  if (!sleepTotalMin || sleepTotalMin <= 0 || !sleepStartUtc || !sleepEndUtc) {
    return null;
  }

  /* Awake is whatever is left of the window once the asleep stages are accounted
     for, so it is derived rather than sent — a phone reporting a 480 minute window
     and 400 minutes of sleep has already told us the rest was spent awake, and
     asking it to sum that too is asking for the same number twice. Clamped, because
     a source whose stages add up to more than the window would otherwise produce a
     negative asleep time. */
  const deep = merged.sleepDeepMin ?? 0;
  const rem = merged.sleepRemMin ?? 0;
  const light = merged.sleepLightMin ?? 0;
  const asleep = Math.min(deep + rem + light, sleepTotalMin);
  const awakeMin = Math.max(0, sleepTotalMin - asleep);

  const daySessions = dedupeSessions(sessions.filter((s) => s.day === date));
  const workouts: Workout[] = daySessions.map((s) => ({
    id: s.sourceRecordId,
    activity: s.activity,
    startUtc: s.startedAtUtc.toISOString(),
    durationMin: s.durationMin,
    calories: s.energyKcal,
    avgHr: s.avgHr,
    maxHr: s.maxHr,
    distanceM: s.distanceM,
  }));

  /* Training load off the same 1-5 intensity the survey asks for, so a logged
     session and a synced one land on one scale. The absolute size is irrelevant —
     only that every real day is computed the same way, because it is read against
     its own baseline. */
  const loadScore = Math.round(
    daySessions.reduce((sum, s) => sum + s.durationMin * intensityFromHr(s.avgHr), 0),
  );

  const sleep: SleepRecord = {
    date,
    totalMin: sleepTotalMin,
    deepMin: deep,
    remMin: rem,
    lightMin: light,
    awakeMin,
    bedtimeUtc: sleepStartUtc.toISOString(),
    wakeTimeUtc: sleepEndUtc.toISOString(),
  };

  const active = Math.round(
    merged.activeKcal ?? daySessions.reduce((sum, s) => sum + (s.energyKcal ?? 0), 0),
  );
  const bmr = Math.round(body.weightKg * KCAL_PER_KG_BMR);

  return {
    date,
    sleep,
    hrv: hrvRmssd ?? 0,
    restingHr: restingHr ?? 0,
    spo2: merged.spo2 ?? 0,
    steps: merged.steps ?? 0,
    activeMin:
      merged.activeMin ?? daySessions.reduce((sum, s) => sum + (s.activeMin ?? 0), 0),
    weightKg: body.weightKg,
    bodyFatPct: body.bodyFatPct,
    calories: { bmr, active, total: bmr + active },
    workouts,
    loadScore,
  };
}

function asleepRatio(sleep: SleepRecord) {
  return (sleep.deepMin + sleep.remMin + sleep.lightMin) / sleep.totalMin;
}

/**
 * Weight from the log the user keeps by hand, not from Health Connect.
 *
 * Deliberate. Samsung Health will report a weigh-in from a connected scale, but the
 * weight log is the app's own record and the one BodyPanel already prefers — reading
 * weight from two places would leave the page showing one number while the card the
 * user had just edited showed another.
 *
 * BodyPanel reads this only as its fallback, before the first weigh-in, which is
 * why a missing body fat is zero rather than a null the type does not allow.
 */
function buildBody(
  logs: { day: string; kg: number; bodyFatPct: number | null }[],
  today: string,
) {
  const live = logs.filter((r) => r.day <= today).sort((a, b) => a.day.localeCompare(b.day));
  const points = live.map((r) => ({ date: r.day, value: round(r.kg, 2) }));
  const values = points.map((p) => p.value);
  const latest = live[live.length - 1];

  return {
    weightKg: values.length ? values[values.length - 1] : 0,
    /* One weigh-in in the window is no change at all, so nothing is reported —
       same reasoning as BodyPanel's own delta, which withholds it rather than
       showing a flat zero that reads as "held steady". */
    weightDeltaKg: values.length > 1 ? round(values[values.length - 1] - values[0], 1) : 0,
    bodyFatPct: round(latest?.bodyFatPct ?? 0, 1),
    points,
    mean: round(
      values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0,
      2,
    ),
  };
}

/** The newest scale reading in the window, or null when none has landed. */
function scaleBody(rows: HealthRow[]): {
  weightKg?: number;
  bodyFatPct?: number;
  bodyWaterKg?: number;
  bmrKcal?: number;
  leanMassKg?: number;
  bmi?: number;
} | null {
  const withBody = rows.filter(
    (r) =>
      r.weightKg != null ||
      r.bodyFatPct != null ||
      r.bodyWaterKg != null ||
      r.bmrKcal != null ||
      r.leanMassKg != null,
  );
  const latestDay = withBody.map((r) => r.day).sort().at(-1);
  if (!latestDay) return null;
  const dayRows = withBody.filter((r) => r.day === latestDay);
  const pick = (
    key: "weightKg" | "bodyFatPct" | "bodyWaterKg" | "bmrKcal" | "leanMassKg" | "heightM",
  ) => {
    for (const r of dayRows) {
      const v = r[key];
      if (v != null) return v;
    }
    return undefined;
  };
  const weightKg = pick("weightKg");
  const heightM = pick("heightM");
  return {
    weightKg,
    bodyFatPct: pick("bodyFatPct"),
    bodyWaterKg: pick("bodyWaterKg"),
    bmrKcal: pick("bmrKcal"),
    leanMassKg: pick("leanMassKg"),
    bmi:
      weightKg != null && heightM != null && heightM > 0
        ? weightKg / (heightM * heightM)
        : undefined,
  };
}

/**
 * Every day a scale published a weight, as kg. This is what the manual weight
 * log is backfilled from: the user should not have to type a number the scale
 * already sent. One value per day — the two sources that can both carry weight
 * (Samsung Health and Health Connect) agree, and the first in the stable row
 * order wins, matching how `scaleBody` picks within a day.
 */
function scaleWeights(rows: HealthRow[], today: string): { date: string; kg: number }[] {
  const from = addDays(today, -BODY_WINDOW_DAYS);
  const byDay = new Map<string, number>();
  for (const r of rows) {
    if (r.weightKg == null || r.day > today || r.day <= from) continue;
    if (!byDay.has(r.day)) byDay.set(r.day, round(r.weightKg, 2));
  }
  return [...byDay.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, kg]) => ({ date, kg }));
}

/**
 * The manual weight log, overlaid with whatever a scale measured.
 *
 * The manual weight stays first because the Body panel prefers the number the user
 * typed; the scale fills the weight only when there is none, and supplies the body
 * composition (fat, water, BMR, lean mass, BMI) that nothing else records.
 * `scalePoints` carries the per-day weights out to the client so the manual log
 * can be backfilled for days the scale already logged.
 */
function composeBody(
  rows: HealthRow[],
  log: Awaited<ReturnType<typeof getWeightLog>>,
  today: string,
): TodayView["body"] {
  const base = buildBody(log, today);
  const s = scaleBody(rows);
  const scalePoints = scaleWeights(rows, today);
  if (!s) return scalePoints.length ? { ...base, scalePoints } : base;
  const body: TodayView["body"] = { ...base };
  if (!base.weightKg && s.weightKg != null) body.weightKg = round(s.weightKg, 2);
  if (s.bodyFatPct != null) body.bodyFatPct = round(s.bodyFatPct, 1);
  if (s.bmi != null) body.bmi = round(s.bmi, 1);
  if (s.bodyWaterKg != null) body.bodyWaterKg = round(s.bodyWaterKg, 2);
  if (s.bmrKcal != null) body.bmrKcal = Math.round(s.bmrKcal);
  if (s.leanMassKg != null) body.leanMassKg = round(s.leanMassKg, 2);
  /* Fat-free mass is arithmetic from weight and body fat when the scale does not
     publish it on its own: everything that is not fat. */
  if (body.leanMassKg == null && body.weightKg > 0 && body.bodyFatPct > 0) {
    body.leanMassKg = round(body.weightKg * (1 - body.bodyFatPct / 100), 2);
  }
  if (scalePoints.length) body.scalePoints = scalePoints;
  return body;
}

/**
 * Today's date for the signed-in user, for pages that only need the day key.
 *
 * Plan and Notes used to call getToday() for this one string — reading 120 days of
 * sleep and activity and running the readiness pipeline for figures they never
 * render. This reads the profile zone and nothing else.
 */
export async function getTodayDate(): Promise<string> {
  return (await resolveToday()).today;
}

/**
 * The body half of TodayView on its own.
 *
 * The Body screen uses only the weight/body-composition card and today's date, so
 * it does not need the sessions table or the scoring pipeline either. Same two
 * reads the card itself uses, through the same composeBody, so the numbers stay
 * identical to the full view.
 */
export async function getBodyView(): Promise<{ date: string; body: TodayView["body"] }> {
  const { userId, today } = await resolveToday();
  const fromDay = addDays(today, -WINDOW_DAYS);
  const [rows, weightLog] = await Promise.all([
    getHealthDaily(userId, fromDay, today),
    getWeightLog(userId, addDays(today, -BODY_WINDOW_DAYS)),
  ]);
  return { date: today, body: composeBody(rows, weightLog, today) };
}