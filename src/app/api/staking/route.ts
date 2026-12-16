import { connection, NextResponse } from "next/server";
import { SLIPS_CONTRACTS } from "@/lib/contracts/abis";
import {
  ROBINHOOD_CHAIN_ID,
  slipsProtocolAdapter,
  UpstreamUnavailableError,
} from "@/lib/protocol/adapter";

export async function GET() {
  await connection();
  try {
    const [chainStatus, vaultSnapshot] = await Promise.all([
      slipsProtocolAdapter.getChainStatus(),
      slipsProtocolAdapter.getVaultSnapshot(),
    ]);

    return NextResponse.json(
      {
        chainId: ROBINHOOD_CHAIN_ID,
        executionMode: "live-onchain-4663",
        contracts: {
          slipsStaking: SLIPS_CONTRACTS.slipsStaking,
          slipsVault: SLIPS_CONTRACTS.slipsVault,
          slipsFactory: SLIPS_CONTRACTS.slipsFactory,
          usdg: SLIPS_CONTRACTS.usdg,
        },
        chainStatus,
        vaultSnapshot,
        fetchedAt: new Date().toISOString(),
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (err) {
    const statusCode =
      err instanceof UpstreamUnavailableError ? err.statusCode : 503;
    return NextResponse.json(
      {
        chainId: ROBINHOOD_CHAIN_ID,
        executionMode: "live-onchain-4663",
        status: "unavailable",
        error:
          err instanceof Error
            ? err.message
            : "Unable to read SlipsStaking state on Chain 4663",
      },
      { status: statusCode }
    );
  }
}
