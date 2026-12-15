import { connection, NextResponse } from "next/server";
import {
  clipProtocolAdapter,
  ROBINHOOD_CHAIN_ID,
  ROBINHOOD_EXPLORER_URL,
  UpstreamUnavailableError,
} from "@/lib/protocol/adapter";

export async function GET() {
  await connection();
  try {
    const status = await clipProtocolAdapter.getChainStatus();
    return NextResponse.json(status, {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (err) {
    const statusCode =
      err instanceof UpstreamUnavailableError ? err.statusCode : 502;
    return NextResponse.json(
      {
        chainId: ROBINHOOD_CHAIN_ID,
        explorerBaseUrl: ROBINHOOD_EXPLORER_URL,
        status: "unavailable",
        error:
          err instanceof Error
            ? err.message
            : "Robinhood Chain 4663 RPC unavailable",
      },
      { status: statusCode }
    );
  }
}
