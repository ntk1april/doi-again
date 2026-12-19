/**
 * Real Stock Prices Integration with Multiple API Support
 * Primary: Finnhub API (https://finnhub.io/)
 * Fallback: Alpha Vantage API (https://www.alphavantage.co/)
 */

// Cache prices for 12 seconds
const priceCache: Record<string, { price: number; timestamp: number }> = {};
const CACHE_DURATION = 12 * 1000; // 12 seconds

const FINNHUB_API_KEY = process.env.FINNHUB_API_KEY;
const ALPHAVANTAGE_API_KEY = process.env.ALPHAVANTAGE_API_KEY;

export interface StockQuoteSnapshot {
  c: number; // Current price
  d: number; // Change
  dp: number; // Percent change
  h: number; // High price of the day
  l: number; // Low price of the day
  o: number; // Open price of the day
  pc: number; // Previous close price
  t: number; // Unix timestamp in seconds
}

/**
 * Fetch full quote from Finnhub API
 */
async function getQuoteFromFinnhub(
  symbol: string,
  revalidateSeconds: number = 12,
): Promise<StockQuoteSnapshot | null> {
  if (!FINNHUB_API_KEY) {
    return null;
  }

  try {
    const response = await fetch(
      `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${FINNHUB_API_KEY}`,
      { next: { revalidate: revalidateSeconds } },
    );

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    if (data && typeof data.c === "number" && data.c > 0) {
      return {
        c: data.c,
        d: data.d ?? 0,
        dp: data.dp ?? 0,
        h: data.h ?? 0,
        l: data.l ?? 0,
        o: data.o ?? 0,
        pc: data.pc ?? 0,
        t: data.t || Math.floor(Date.now() / 1000),
      };
    }
    return null;
  } catch (error) {
    console.error(`Finnhub quote error for ${symbol}:`, error);
    return null;
  }
}

/**
 * Fetch full quote from Alpha Vantage API
 */
async function getQuoteFromAlphaVantage(
  symbol: string,
  revalidateSeconds: number = 12,
): Promise<StockQuoteSnapshot | null> {
  if (!ALPHAVANTAGE_API_KEY || ALPHAVANTAGE_API_KEY === "demo") {
    return null;
  }

  try {
    const response = await fetch(
      `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(symbol)}&apikey=${ALPHAVANTAGE_API_KEY}`,
      { next: { revalidate: revalidateSeconds } },
    );

    if (!response.ok) {
      return null;
    }

    const data = await response.json();

    // Check for API errors or rate limit notes
    if (data["Note"] || data["Information"] || data["Error Message"]) {
      return null;
    }

    const quote = data["Global Quote"];
    if (quote && quote["05. price"]) {
      const price = parseFloat(quote["05. price"]);
      if (!isNaN(price) && price > 0) {
        const changePercentRaw = quote["10. change percent"];
        const changePercent = changePercentRaw
          ? parseFloat(String(changePercentRaw).replace("%", ""))
          : 0;
        return {
          c: price,
          d: parseFloat(quote["09. change"]) || 0,
          dp: isNaN(changePercent) ? 0 : changePercent,
          h: parseFloat(quote["03. high"]) || 0,
          l: parseFloat(quote["04. low"]) || 0,
          o: parseFloat(quote["02. open"]) || 0,
          pc: parseFloat(quote["08. previous close"]) || 0,
          t: Math.floor(Date.now() / 1000),
        };
      }
    }

    return null;
  } catch (error) {
    console.error(`Alpha Vantage quote error for ${symbol}:`, error);
    return null;
  }
}

/**
 * Get stock quote snapshot with Finnhub as primary and Alpha Vantage as fallback
 */
export async function getStockQuoteSnapshot(
  symbol: string,
  revalidateSeconds: number = 30,
): Promise<StockQuoteSnapshot | null> {
  const upperSymbol = symbol.toUpperCase();

  const finnhubQuote = await getQuoteFromFinnhub(upperSymbol, revalidateSeconds);
  if (finnhubQuote) {
    return finnhubQuote;
  }

  return await getQuoteFromAlphaVantage(upperSymbol, revalidateSeconds);
}

/**
 * Fetch price from Finnhub API
 */
async function getPriceFromFinnhub(symbol: string): Promise<number | null> {
  const quote = await getQuoteFromFinnhub(symbol, 12);
  return quote ? quote.c : null;
}

/**
 * Fetch price from Alpha Vantage API
 */
async function getPriceFromAlphaVantage(
  symbol: string,
): Promise<number | null> {
  const quote = await getQuoteFromAlphaVantage(symbol, 12);
  return quote ? quote.c : null;
}

/**
 * Get real stock price with automatic API fallback and caching
 */
export async function getRealStockPrice(symbol: string): Promise<number> {
  const upperSymbol = symbol.toUpperCase();

  // Check cache first
  const cached = priceCache[upperSymbol];
  if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
    return cached.price;
  }

  // Primary: Finnhub
  let price = await getPriceFromFinnhub(upperSymbol);

  // Fallback: Alpha Vantage
  if (!price) {
    price = await getPriceFromAlphaVantage(upperSymbol);
  }

  // If both APIs fail, try to use expired cache, otherwise throw error
  if (!price) {
    if (cached) {
      console.warn(
        `APIs failed for ${upperSymbol}, using expired cached price`,
      );
      // Update timestamp to avoid spamming APIs on every request while rate-limited
      priceCache[upperSymbol].timestamp = Date.now();
      return cached.price;
    }

    throw new Error(
      `Unable to fetch price for ${upperSymbol}. APIs not configured or unavailable.`,
    );
  }

  // Cache the price
  priceCache[upperSymbol] = {
    price,
    timestamp: Date.now(),
  };

  return price;
}
