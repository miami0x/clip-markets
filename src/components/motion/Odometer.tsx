"use client";

import type { CSSProperties } from "react";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function Odometer({
  value,
  className = "",
}: {
  value: string;
  className?: string;
}) {
  let digitIdx = 0;

  return (
    <span className={`slips-odo ${className}`}>
      <span className="slips-odo-sr">{value}</span>
      {Array.from(value).map((ch, idx) => {
        const isDigit = ch >= "0" && ch <= "9";
        if (!isDigit) {
          return (
            <span key={`sep-${idx}-${ch}`} aria-hidden="true">
              {ch}
            </span>
          );
        }
        const k = digitIdx++;
        const style = {
          "--d": Number(ch),
          "--k": k,
        } as CSSProperties;

        return (
          <span key={`d-${idx}`} className="slips-odo-digit" aria-hidden="true">
            <span className="slips-odo-col" style={style}>
              {DIGITS.map((d) => (
                <span key={d}>{d}</span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}
