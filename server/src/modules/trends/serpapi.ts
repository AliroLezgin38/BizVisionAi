import { env } from "../../env.js";

export interface MarketTrend {
  keyword: string;
  direction: "up" | "down" | "flat";
  score: number;
  recent: number;
  earlier: number;
}

interface TimelinePoint {
  values?: { query?: string; extracted_value?: number }[];
}

/** Compares the average interest of the last four weeks with the weeks before. */
export function trendsFromTimeline(keywords: string[], timeline: TimelinePoint[]): MarketTrend[] {
  const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
  const recentPoints = Math.max(1, Math.round(timeline.length / 3));
  return keywords.flatMap((keyword, index) => {
    const values = timeline.map((point) => Number(point.values?.[index]?.extracted_value ?? 0));
    const recent = average(values.slice(-recentPoints));
    const earlier = average(values.slice(0, -recentPoints));
    // Interest is 0–100; below 1 the search volume is too small to call a trend.
    if (Math.max(recent, earlier) < 1) return [];
    const ratio = earlier > 0 ? recent / earlier : 2;
    return [
      {
        keyword,
        direction: ratio > 1.1 ? ("up" as const) : ratio < 0.9 ? ("down" as const) : ("flat" as const),
        score: Math.max(1, Math.min(100, Math.round(ratio * 50))),
        recent: Math.round(recent * 10) / 10,
        earlier: Math.round(earlier * 10) / 10,
      },
    ];
  });
}

/** Google Trends interest in Azerbaijan over three months, via the official SerpApi. */
export async function fetchMarketTrends(keywords: string[]): Promise<MarketTrend[]> {
  // Google Trends compares at most five terms at a time.
  const terms = keywords.map((word) => word.replace(/,/g, " ").trim()).filter(Boolean).slice(0, 5);
  if (!terms.length) return [];
  const query = new URLSearchParams({
    engine: "google_trends",
    q: terms.join(","),
    geo: "AZ",
    date: "today 3-m",
    data_type: "TIMESERIES",
    api_key: env.trend.apiKey,
  });
  const response = await fetch(`https://serpapi.com/search.json?${query}`, { signal: AbortSignal.timeout(20_000) });
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    interest_over_time?: { timeline_data?: TimelinePoint[] };
  };
  if (!response.ok) throw new Error(`SerpApi ${response.status}: ${body.error ?? "naməlum xəta"}`);
  return trendsFromTimeline(terms, body.interest_over_time?.timeline_data ?? []);
}
