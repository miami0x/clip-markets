import { connection, NextResponse } from "next/server";
import {
  clipProtocolAdapter,
  ROBINHOOD_CHAIN_ID,
  UpstreamUnavailableError,
} from "@/lib/protocol/adapter";

export async function GET() {
  await connection();
  try {
    const payload = await clipProtocolAdapter.getMarkets();
    return NextResponse.json(payload, {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (err) {
    const statusCode =
      err instanceof UpstreamUnavailableError ? err.statusCode : 503;
    return NextResponse.json(
      {
        chainId: ROBINHOOD_CHAIN_ID,
        status: "unavailable",
        markets: [],
        referenceTranches: [],
        error:
          err instanceof Error
            ? err.message
            : "Upstream market discovery failed",
      },
      { status: statusCode }
    );
  }
}
