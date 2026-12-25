// lib/dateUtils.ts
// Local-calendar date helpers to prevent UTC midnight shifts (e.g. 00:00–05:29 IST).

/** Format a Date as local YYYY-MM-DD (never uses toISOString() UTC date slicing). */
export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface LocalDay {
  today: string;
  timeZone: string;
}

export function localDay(date = new Date()): LocalDay {
  return {
    today: getLocalDateString(date),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  };
}

/** Convert an ISO timestamp string from the DB into a local YYYY-MM-DD key. */
export function getLocalDateKeyFromIso(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return getLocalDateString();
  return getLocalDateString(d);
}

/** Return inclusive UTC ISO bounds corresponding to the full local calendar day. */
export function getLocalDayRangeUtc(localDateStr: string): {
  startIso: string;
  endIso: string;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((localDateStr || '').trim());
  if (!match) {
    const today = getLocalDateString();
    return getLocalDayRangeUtc(today);
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const start = new Date(year, month, day, 0, 0, 0, 0);
  const end = new Date(year, month, day, 23, 59, 59, 999);
  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  };
}

/** Parse a local YYYY-MM-DD string into a local-midnight Date object. */
export function parseLocalDate(localDateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((localDateStr || '').trim());
  if (!match) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** Shift a local YYYY-MM-DD string by +/- N calendar days. */
export function shiftLocalDate(localDateStr: string, deltaDays: number): string {
  const d = parseLocalDate(localDateStr);
  d.setDate(d.getDate() + deltaDays);
  return getLocalDateString(d);
}

/** Format a local YYYY-MM-DD string as "Today", "Yesterday", or "Mon, Jan 5". */
export function formatDisplayDate(localDateStr: string): string {
  const target = parseLocalDate(localDateStr);
  const todayStr = getLocalDateString();
  const yesterdayStr = shiftLocalDate(todayStr, -1);

  if (localDateStr === todayStr) return 'Today';
  if (localDateStr === yesterdayStr) return 'Yesterday';
  return target.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

/** Validate a YYYY-MM-DD date string. */
export function isValidLocalDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = parseLocalDate(value);
  return getLocalDateString(d) === value;
}

/** Compute streak metrics from a list of logged_at ISO timestamps in local time. */
export interface StreakMetrics {
  currentStreak: number;
  longestStreak: number;
  daysThisWeek: number;
  weekLoggedFlags: boolean[]; // Mon..Sun (index 0 = Mon, 6 = Sun)
  totalDaysLogged: number;
}

export function computeStreakMetrics(isoTimestamps: string[]): StreakMetrics {
  const uniqueDays = new Set<string>();
  for (const iso of isoTimestamps) {
    if (iso) uniqueDays.add(getLocalDateKeyFromIso(iso));
  }

  return computeDayStreaks(uniqueDays, getLocalDateString());
}

export function computeDayStreaks(uniqueDays: ReadonlySet<string>, todayStr: string): StreakMetrics {
  const totalDaysLogged = uniqueDays.size;
  const yesterdayStr = shiftLocalDate(todayStr, -1);

  // Current streak
  let currentStreak = 0;
  if (uniqueDays.has(todayStr) || uniqueDays.has(yesterdayStr)) {
    let cursor = uniqueDays.has(todayStr) ? todayStr : yesterdayStr;
    while (uniqueDays.has(cursor)) {
      currentStreak += 1;
      cursor = shiftLocalDate(cursor, -1);
    }
  }

  // Longest streak across all returned days
  const sortedAsc = Array.from(uniqueDays).sort();
  let longestStreak = 0;
  let run = 0;
  let prevDay: string | null = null;
  for (const day of sortedAsc) {
    if (prevDay && shiftLocalDate(prevDay, 1) === day) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevDay = day;
  }

  // This week Mon..Sun flags
  const jsDay = parseLocalDate(todayStr).getDay(); // 0=Sun..6=Sat
  const offsetFromMonday = (jsDay + 6) % 7; // Mon=0..Sun=6
  const mondayStr = shiftLocalDate(todayStr, -offsetFromMonday);

  const weekLoggedFlags: boolean[] = [];
  let daysThisWeek = 0;
  for (let i = 0; i < 7; i++) {
    const dayKey = shiftLocalDate(mondayStr, i);
    const logged = uniqueDays.has(dayKey);
    weekLoggedFlags.push(logged);
    if (logged) daysThisWeek += 1;
  }

  return {
    currentStreak,
    longestStreak,
    daysThisWeek,
    weekLoggedFlags,
    totalDaysLogged,
  };
}

/** Suggest once when starting a new meal. Confirmation owns subsequent edits. */
export function localMealType(now = new Date()): 'breakfast' | 'lunch' | 'snack' | 'dinner' {
  const hour = now.getHours();
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 19 && hour < 23) return 'dinner';
  return 'snack';
}

export function localMealLabel(now = new Date()): string {
  const type = localMealType(now);
  return type[0].toUpperCase() + type.slice(1);
}
