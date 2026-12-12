export function pad2(value: string | number): string {
  return String(value).padStart(2, "0");
}

export function getBerlinDateString(date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(date);
}

export function addDays(dateString: string, days: number): string {
  const date = new Date(`${dateString}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** UTC offset in Berlin at midday on the given date, e.g. "+0100". */
export function berlinOffset(dateString: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Berlin",
    timeZoneName: "longOffset"
  }).formatToParts(new Date(`${dateString}T12:00:00Z`));

  const raw = parts.find((part) => part.type === "timeZoneName")?.value;
  const match = raw?.match(/GMT([+-])(\d{2}):(\d{2})/);
  return match ? `${match[1]}${match[2]}${match[3]}` : "+0100";
}

export function berlinDate(dateString: string, time: string): Date {
  const offset = berlinOffset(dateString);
  return new Date(
    `${dateString}T${time}:00${offset.slice(0, 3)}:${offset.slice(3)}`
  );
}
