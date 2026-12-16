import { ImageResponse } from "next/og";

export const alt =
  "Slips Market — Fractional Stock Options as ERC-20 Slips · Robinhood Chain 4663";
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
          flexDirection: "row",
          backgroundColor: "#F2F3F5",
          color: "#111318",
          fontFamily: "monospace",
        }}
      >
        {/* Left 55% Daylight Pixel-Brutalist Panel */}
        <div
          style={{
            width: "55%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "44px 48px",
            backgroundColor: "#F2F3F5",
            borderRight: "3px solid #111318",
          }}
        >
          {/* Top rule nav */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: "2px solid #111318",
              borderBottom: "2px solid #111318",
              padding: "12px 0",
            }}
          >
            <div style={{ display: "flex", fontSize: "28px", fontWeight: 700 }}>
              <span style={{ color: "#7C69FF", marginRight: "10px" }}>
                SLIPS
              </span>
              <span style={{ color: "#111318" }}>MARKET.</span>
            </div>
            <span
              style={{
                fontSize: "15px",
                fontWeight: 700,
                backgroundColor: "#B8F83B",
                border: "2px solid #111318",
                padding: "4px 10px",
              }}
            >
              CHAIN 4663
            </span>
          </div>

          {/* Center headline */}
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                fontSize: "56px",
                fontWeight: 700,
                lineHeight: 1.06,
                letterSpacing: "-0.03em",
              }}
            >
              <span>SLIPS MARKET</span>
              <span style={{ fontSize: "34px", marginTop: "8px" }}>
                FRACTIONAL STOCK OPTIONS.
              </span>
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "4px",
                fontSize: "20px",
                lineHeight: 1.4,
                color: "#525866",
              }}
            >
              <span style={{ color: "#7C69FF", fontWeight: 700 }}>
                1 share = 1,000 tradeable ERC-20 slips · Robinhood Chain 4663
              </span>
              <span>1-click ETH or USDG execution with real USDG staking yield.</span>
            </div>
          </div>

          {/* Bottom live pill */}
          <div style={{ display: "flex", gap: "14px", alignItems: "center" }}>
            <div
              style={{
                display: "flex",
                background: "linear-gradient(90deg, #7BA8FF, #9482FF)",
                color: "#FFFFFF",
                border: "2px solid #111318",
                padding: "12px 22px",
                fontSize: "18px",
                fontWeight: 700,
              }}
            >
              → TRADE SLIPS
            </div>
            <div
              style={{
                display: "flex",
                backgroundColor: "#FFFFFF",
                border: "2px solid #111318",
                padding: "12px 18px",
                fontSize: "16px",
                fontWeight: 700,
              }}
            >
              ROBINHOOD CHAIN 4663
            </div>
          </div>
        </div>

        {/* Right 45% Periwinkle Gradient Stage */}
        <div
          style={{
            width: "45%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "44px 44px",
            background: "linear-gradient(180deg, #9482FF 0%, #7BA8FF 100%)",
            color: "#FFFFFF",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: "2px solid rgba(255,255,255,0.85)",
              borderBottom: "2px solid rgba(255,255,255,0.85)",
              padding: "12px 0",
              fontSize: "17px",
              fontWeight: 700,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <span
                style={{
                  width: "10px",
                  height: "10px",
                  backgroundColor: "#B8F83B",
                }}
              />
              <span>4663 ON-CHAIN</span>
            </div>
            <span style={{ color: "#B8F83B" }}>01 // ISO</span>
          </div>

          {/* Giant 01 + clearing ticket */}
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div
              style={{
                fontSize: "88px",
                fontWeight: 700,
                lineHeight: 0.95,
                color: "#FFFFFF",
              }}
            >
              01
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                border: "2px solid #FFFFFF",
                backgroundColor: "rgba(255,255,255,0.14)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "14px 18px",
                  borderBottom: "1px solid rgba(255,255,255,0.8)",
                }}
              >
                <span style={{ fontSize: "24px", fontWeight: 700 }}>
                  cNVDA-126C
                </span>
                <span
                  style={{
                    fontSize: "14px",
                    fontWeight: 700,
                    backgroundColor: "#B8F83B",
                    color: "#111318",
                    padding: "4px 10px",
                  }}
                >
                  CALL · LIVE
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "16px 18px",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column" }}>
                  <span style={{ fontSize: "13px", opacity: 0.85 }}>
                    FRACTIONAL UNIT
                  </span>
                  <span style={{ fontSize: "22px", fontWeight: 700 }}>
                    1,000 SLIPS / SHARE
                  </span>
                </div>
                <div
                  style={{
                    display: "flex",
                    backgroundColor: "#B8F83B",
                    color: "#111318",
                    border: "2px solid #111318",
                    padding: "10px 14px",
                    fontSize: "15px",
                    fontWeight: 700,
                  }}
                >
                  BUY SLIPS
                </div>
              </div>
            </div>
          </div>

          {/* Acid-Lime Stats Footer */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              borderTop: "2px solid rgba(255,255,255,0.7)",
              paddingTop: "16px",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span
                style={{ fontSize: "28px", fontWeight: 700, color: "#B8F83B" }}
              >
                8
              </span>
              <span style={{ fontSize: "13px" }}>LIVE EQUITIES</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span
                style={{ fontSize: "28px", fontWeight: 700, color: "#B8F83B" }}
              >
                1,000
              </span>
              <span style={{ fontSize: "13px" }}>SLIPS / SHARE</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span
                style={{ fontSize: "28px", fontWeight: 700, color: "#B8F83B" }}
              >
                24/7
              </span>
              <span style={{ fontSize: "13px" }}>ETH &amp; USDG</span>
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
