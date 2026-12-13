export function mapDepartures(rows: readonly Record<string, unknown>[], now: number) {
  const entries = rows.flatMap(row => {
    const time = typeof row.scheduled_departure === "number" ? row.scheduled_departure :
      typeof row.scheduled_departure === "string" && /^\d{10}$/.test(row.scheduled_departure) ? Number(row.scheduled_departure) : NaN;
    const route = typeof row.route === "string" ? row.route.trim() : "";
    return route && route.length <= 64 && Number.isFinite(time) && time >= now && time <= now + 7200
      ? [{ route, time }] : [];
  }).sort((a,b) => a.time - b.time);
  // Different trips with an identical pill do not use another row.
  return [...new Map(entries.map(e => [JSON.stringify([e.route,e.time]),e])).values()].slice(0,3);
}
