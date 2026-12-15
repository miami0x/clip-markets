import { ImageResponse } from "next/og";

export const alt =
  "Clip Markets ($CLIP) — Stock options you trade like normal coins · Robinhood Chain 4663";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#F7F6F1",
          color: "#0D1B2A",
          padding: "44px",
          fontFamily: "Georgia, serif",
        }}
      >
        {/* Outer institutional hairline frame */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            width: "100%",
            height: "100%",
            border: "2px solid #DDD9CE",
            backgroundColor: "#FCFBF8",
            padding: "44px 52px",
          }}
        >
          {/* Top bar */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderBottom: "1px solid #DDD9CE",
              paddingBottom: "22px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
              <span
                style={{
                  fontSize: "40px",
                  letterSpacing: "-0.02em",
                  color: "#0D1B2A",
                }}
              >
                Clip Markets
              </span>
              <span
                style={{
                  fontFamily: "monospace",
                  fontSize: "20px",
                  fontWeight: 600,
                  padding: "5px 12px",
                  border: "1px solid #DDD9CE",
                  backgroundColor: "#EFECE4",
                  color: "#0D1B2A",
                }}
              >
                $CLIP
              </span>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                fontFamily: "monospace",
                fontSize: "18px",
                color: "#0E9F6E",
                border: "1px solid #0E9F6E",
                backgroundColor: "#E6F5EF",
                padding: "8px 16px",
              }}
            >
              <span
                style={{
                  width: "10px",
                  height: "10px",
                  borderRadius: "999px",
                  backgroundColor: "#0E9F6E",
                }}
              />
              <span>ROBINHOOD CHAIN · 4663</span>
            </div>
          </div>

          {/* Center headline */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "18px",
              marginTop: "12px",
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                fontSize: "76px",
                lineHeight: 1.04,
                letterSpacing: "-0.02em",
                color: "#0D1B2A",
              }}
            >
              <span>Stock options you trade</span>
              <span style={{ fontStyle: "italic", color: "#0E9F6E" }}>
                like normal coins.
              </span>
            </div>
            <div
              style={{
                fontFamily: "sans-serif",
                fontSize: "24px",
                color: "#4A5568",
              }}
            >
              Stock options you trade like normal coins · Robinhood Chain 4663
            </div>
          </div>

          {/* Bottom clearing strip */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: "1px solid #DDD9CE",
              paddingTop: "22px",
              fontFamily: "monospace",
              fontSize: "18px",
              color: "#4A5568",
            }}
          >
            <div style={{ display: "flex", gap: "28px" }}>
              <span style={{ color: "#0D1B2A", fontWeight: 600 }}>
                1 SHARE = 1,000 ERC-20 SLIPS
              </span>
              <span>NVDA · TSLA · MSTR · SPY</span>
            </div>
            <span style={{ color: "#0E9F6E", fontWeight: 600 }}>
              cNVDA-130-JAN27 → UNISWAP v4
            </span>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
