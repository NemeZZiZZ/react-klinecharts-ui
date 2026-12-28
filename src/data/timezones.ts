export interface TimezoneOption {
  key: string;
  localeKey: string;
}

export const TIMEZONES: TimezoneOption[] = [
  { key: "Etc/UTC", localeKey: "utc" },
  { key: "Pacific/Honolulu", localeKey: "honolulu" },
  { key: "America/Juneau", localeKey: "juneau" },
  { key: "America/Los_Angeles", localeKey: "los_angeles" },
  { key: "America/Chicago", localeKey: "chicago" },
  { key: "America/Toronto", localeKey: "toronto" },
  { key: "America/Sao_Paulo", localeKey: "sao_paulo" },
  { key: "Europe/London", localeKey: "london" },
  { key: "Europe/Berlin", localeKey: "berlin" },
  { key: "Asia/Bahrain", localeKey: "bahrain" },
  { key: "Asia/Dubai", localeKey: "dubai" },
  { key: "Asia/Ashkhabad", localeKey: "ashkhabad" },
  { key: "Asia/Almaty", localeKey: "almaty" },
  { key: "Asia/Bangkok", localeKey: "bangkok" },
  { key: "Asia/Shanghai", localeKey: "shanghai" },
  { key: "Asia/Tokyo", localeKey: "tokyo" },
  { key: "Australia/Sydney", localeKey: "sydney" },
  { key: "Pacific/Norfolk", localeKey: "norfolk" },
];

/**
 * Formats a time zone's UTC offset at the given instant as `UTC+2`, `UTC-8`, `UTC+5:30` or `UTC+0`.
 * Derived from the zone's own DST rules through `Intl`, so it never goes stale.
 */
export function getTimezoneOffset(
  timeZone: string,
  date: Date = new Date()
): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);

  // The zone's wall clock read as if it were UTC: the gap to the real instant is the offset.
  const wallClockAsUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second")
  );
  const minutes = Math.round((wallClockAsUtc - date.getTime()) / 60_000);
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const rest = abs % 60;

  return `UTC${sign}${hours}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
}
