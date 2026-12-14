// Time labels of the History rows. The compact label is worded as Paseo's sidebar words it
// (`describeCompactTimeAgo` in Paseo's app): "now" under a minute, then minutes, hours and days,
// and the date itself after a week.

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

export function compactTimeAgo(date: Date, now: Date): string {
  const elapsed = now.getTime() - date.getTime();
  if (elapsed < MINUTE_MS) return "now";
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)}m`;
  if (elapsed < DAY_MS) return `${Math.floor(elapsed / HOUR_MS)}h`;
  if (elapsed < WEEK_MS) return `${Math.floor(elapsed / DAY_MS)}d`;
  return `${date.toLocaleDateString("en-US", { month: "short" })} ${date.getDate()}`;
}

export type HistorySection = "Today" | "Yesterday" | "This week" | "This month" | "Older";

/** The date heading a History row sits under, by calendar day, as Paseo's History page grouped. */
export function historySection(date: Date, now: Date): HistorySection {
  const startOfDay = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  // Rounded: a day with a daylight saving change is 23 or 25 hours long.
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days <= 7) return "This week";
  if (days <= 30) return "This month";
  return "Older";
}
