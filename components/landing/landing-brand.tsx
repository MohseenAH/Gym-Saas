import React from "react";

export function LandingBrand({
  subline = true,
  className = "",
}: {
  subline?: boolean;
  className?: string;
}) {
  return (
    <span className={`ga-brand ${className}`}>
      {/* Official GymApra mark reused directly from public/brand/gymapra-symbol.svg */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/gymapra-symbol.svg"
        alt=""
        width={39}
        height={32}
        aria-hidden="true"
        decoding="async"
        className="ga-brand-icon"
      />
      <span className="ga-brand-copy">
        <span className="ga-brand-word">
          <span className="ga-brand-gym">GYM</span>
          <span className="ga-brand-apra">APRA</span>
        </span>
        {subline && <small>GYM MANAGEMENT PLATFORM</small>}
      </span>
    </span>
  );
}
