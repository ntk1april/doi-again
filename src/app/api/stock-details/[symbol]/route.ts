import { NextRequest, NextResponse } from "next/server";

import { ApiResponse } from "@/types";
import { getStockDetails } from "@/lib/utils/stockDetails";
import { getStockQuoteSnapshot } from "@/lib/utils/stockPrice";
import { getStockBars } from "@/lib/utils/stockBar";

/**
 * GET /api/stock-details/[symbol]
 * Get detailed information about any stock (public endpoint - no auth required)
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ symbol: string }> },
): Promise<NextResponse> {
  try {
    const { symbol } = await params;
    const normalizedSymbol = symbol.toUpperCase();

    // Fetch detailed stock information
    const stockDetails = await getStockDetails(normalizedSymbol);

    const timespan = request.nextUrl.searchParams.get("timespan") || "D";

    try {
      const barsPromise = getStockBars(normalizedSymbol, timespan, 100, 300);
      const quoteFallbackPromise =
        !stockDetails.quote || !stockDetails.quote.c
          ? getStockQuoteSnapshot(normalizedSymbol, 30)
          : Promise.resolve(null);

      const [fallbackQuote, bars] = await Promise.all([
        quoteFallbackPromise,
        barsPromise,
      ]);

      if (fallbackQuote) {
        stockDetails.quote = fallbackQuote;
      }

      if (bars) {
        // @ts-ignore
        stockDetails.bars = bars;
      }
    } catch (err) {
      console.error(
        `Failed to fetch fallback quote/bars for ${normalizedSymbol}:`,
        err,
      );
    }

    return NextResponse.json(
      {
        success: true,
        data: stockDetails,
      } as ApiResponse,
      { status: 200 },
    );
  } catch (error) {
    console.error("Error fetching stock details:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Failed to fetch stock details",
      } as ApiResponse,
      { status: 500 },
    );
  }
}
