const FINNHUB_API_KEY = process.env.FINNHUB_API_KEY;
const ALPHAVANTAGE_API_KEY = process.env.ALPHAVANTAGE_API_KEY;

export interface StockBar {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

function getFinnhubResolution(timespan: string): {
  resolution: string;
  fromOffsetSeconds: number;
} {
  switch (timespan.toUpperCase()) {
    case "M1":
      return { resolution: "1", fromOffsetSeconds: 60 * 60 * 24 };
    case "M5":
      return { resolution: "5", fromOffsetSeconds: 60 * 60 * 24 * 3 };
    case "M15":
      return { resolution: "15", fromOffsetSeconds: 60 * 60 * 24 * 7 };
    case "M30":
      return { resolution: "30", fromOffsetSeconds: 60 * 60 * 24 * 14 };
    case "M60":
    case "M120":
    case "M240":
      return { resolution: "60", fromOffsetSeconds: 60 * 60 * 24 * 30 };
    case "W":
      return { resolution: "W", fromOffsetSeconds: 60 * 60 * 24 * 365 * 2 };
    case "M":
      return { resolution: "M", fromOffsetSeconds: 60 * 60 * 24 * 365 * 5 };
    case "Y":
    case "D":
    default:
      return { resolution: "D", fromOffsetSeconds: 60 * 60 * 24 * 180 };
  }
}

async function getBarsFromFinnhub(
  symbol: string,
  timespan: string,
  count: number,
  revalidateSeconds: number,
): Promise<StockBar[] | null> {
  if (!FINNHUB_API_KEY) return null;

  try {
    const { resolution, fromOffsetSeconds } = getFinnhubResolution(timespan);
    const to = Math.floor(Date.now() / 1000);
    const from = to - fromOffsetSeconds;

    const response = await fetch(
      `https://finnhub.io/api/v1/stock/candle?symbol=${encodeURIComponent(symbol.toUpperCase())}&resolution=${resolution}&from=${from}&to=${to}&token=${FINNHUB_API_KEY}`,
      { next: { revalidate: revalidateSeconds } },
    );

    if (!response.ok) return null;
    const data = await response.json();

    if (
      data.s !== "ok" ||
      !Array.isArray(data.t) ||
      !Array.isArray(data.o) ||
      !Array.isArray(data.h) ||
      !Array.isArray(data.l) ||
      !Array.isArray(data.c)
    ) {
      return null;
    }

    const bars: StockBar[] = data.t.map((timestamp: number, i: number) => ({
      time: new Date(timestamp * 1000).toISOString(),
      open: Number(data.o[i]),
      high: Number(data.h[i]),
      low: Number(data.l[i]),
      close: Number(data.c[i]),
      volume: Number(data.v?.[i] ?? 0),
    }));

    return bars.slice(-count);
  } catch (error) {
    console.error(`Error fetching Finnhub bars for ${symbol}:`, error);
    return null;
  }
}

async function getBarsFromAlphaVantage(
  symbol: string,
  timespan: string,
  count: number,
  revalidateSeconds: number,
): Promise<StockBar[] | null> {
  if (!ALPHAVANTAGE_API_KEY || ALPHAVANTAGE_API_KEY === "demo") return null;

  try {
    const tf = timespan.toUpperCase();
    let url = "";
    let seriesKey = "";

    if (tf === "W") {
      url = `https://www.alphavantage.co/query?function=TIME_SERIES_WEEKLY&symbol=${encodeURIComponent(symbol.toUpperCase())}&apikey=${ALPHAVANTAGE_API_KEY}`;
      seriesKey = "Weekly Time Series";
    } else if (tf === "M") {
      url = `https://www.alphavantage.co/query?function=TIME_SERIES_MONTHLY&symbol=${encodeURIComponent(symbol.toUpperCase())}&apikey=${ALPHAVANTAGE_API_KEY}`;
      seriesKey = "Monthly Time Series";
    } else if (tf.startsWith("M") && tf.length > 1) {
      const intervalMap: Record<string, string> = {
        M1: "1min",
        M5: "5min",
        M15: "15min",
        M30: "30min",
        M60: "60min",
        M120: "60min",
        M240: "60min",
      };
      const interval = intervalMap[tf] || "60min";
      url = `https://www.alphavantage.co/query?function=TIME_SERIES_INTRADAY&symbol=${encodeURIComponent(symbol.toUpperCase())}&interval=${interval}&apikey=${ALPHAVANTAGE_API_KEY}`;
      seriesKey = `Time Series (${interval})`;
    } else {
      url = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(symbol.toUpperCase())}&apikey=${ALPHAVANTAGE_API_KEY}`;
      seriesKey = "Time Series (Daily)";
    }

    const response = await fetch(url, { next: { revalidate: revalidateSeconds } });
    if (!response.ok) return null;

    const data = await response.json();
    if (data["Note"] || data["Information"] || data["Error Message"]) {
      return null;
    }

    const series = data[seriesKey];
    if (!series || typeof series !== "object") return null;

    const bars: StockBar[] = Object.entries(series)
      .map(([dateStr, values]: [string, any]) => ({
        time: new Date(dateStr).toISOString(),
        open: parseFloat(values["1. open"]),
        high: parseFloat(values["2. high"]),
        low: parseFloat(values["3. low"]),
        close: parseFloat(values["4. close"]),
        volume: parseInt(values["5. volume"], 10) || 0,
      }))
      .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());

    return bars.slice(-count);
  } catch (error) {
    console.error(`Error fetching Alpha Vantage bars for ${symbol}:`, error);
    return null;
  }
}

/**
 * Fetch historical OHLCV bars
 * Primary: Finnhub API
 * Fallback: Alpha Vantage API
 */
export async function getStockBars(
  symbol: string,
  timespan: string = "D",
  count: number = 100,
  revalidateSeconds: number = 300,
): Promise<StockBar[] | null> {
  const finnhubBars = await getBarsFromFinnhub(
    symbol,
    timespan,
    count,
    revalidateSeconds,
  );
  if (finnhubBars && finnhubBars.length > 0) {
    return finnhubBars;
  }

  return await getBarsFromAlphaVantage(
    symbol,
    timespan,
    count,
    revalidateSeconds,
  );
}
