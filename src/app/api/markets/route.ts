import { connection, NextRequest, NextResponse } from "next/server";
import {
  INK_CHAIN_ID,
  slipsProtocolAdapter,
  UpstreamUnavailableError,
} from "@/lib/protocol/adapter";

export async function GET(request: NextRequest) {
  await connection();
  try {
    const freshParam = request.nextUrl.searchParams.get("fresh");
    const forceRefresh = freshParam === "1" || freshParam === "true";
    const payload = await slipsProtocolAdapter.getMarkets({ forceRefresh });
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
        chainId: INK_CHAIN_ID,
        executionMode: "live-onchain-57073",
        status: "unavailable",
        markets: [],
        onChainTranches: [],
        referenceTranches: [],
        vaultSnapshot: null,
        error:
          err instanceof Error
            ? err.message
            : "Upstream Ink Mainnet market discovery failed",
      },
      { status: statusCode }
    );
  }
}
