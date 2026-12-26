import { connection, NextRequest, NextResponse } from "next/server";
import {
  slipsProtocolAdapter,
  UpstreamUnavailableError,
} from "@/lib/protocol/adapter";
import { validateQuoteInput } from "@/lib/protocol/validateQuote";

async function handleQuote(rawInput: Record<string, unknown>) {
  const validated = validateQuoteInput(rawInput);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }

  try {
    const result = await slipsProtocolAdapter.buildQuote(validated.data);
    return NextResponse.json(result, {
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
        error:
          err instanceof Error ? err.message : "Failed to compute option quote",
      },
      { status: statusCode }
    );
  }
}

export async function GET(request: NextRequest) {
  await connection();
  const sp = request.nextUrl.searchParams;
  return handleQuote({
    symbol: sp.get("symbol") ?? undefined,
    spotUsd: sp.get("spotUsd") ?? undefined,
    side: sp.get("side") ?? undefined,
    strike: sp.get("strike") ?? undefined,
    expiryDays: sp.get("expiryDays") ?? undefined,
    expiryTimestamp: sp.get("expiryTimestamp") ?? undefined,
    ivPct: sp.get("ivPct") ?? undefined,
    shares: sp.get("shares") ?? undefined,
  });
}

export async function POST(request: NextRequest) {
  await connection();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 }
    );
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Request body must be a JSON object." },
      { status: 400 }
    );
  }

  return handleQuote(body as Record<string, unknown>);
}
