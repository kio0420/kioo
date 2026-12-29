import React from "react";

export const Silhouette: React.FC<{ large?: boolean; label: string }> = ({ large = false, label }) => (
  <div className={`silhouette-box ${large ? "large" : ""}`} aria-label={`${label} 剪影（不使用真實肖像）`} title="剪影（本專案不展示真實肖像）">
    <svg viewBox="0 0 64 76" width={large ? 76 : 42} height={large ? 90 : 50} fill="#3a3f38">
      <circle cx="32" cy="24" r="13" />
      <path d="M10 70 C10 49, 20 42, 32 42 C44 42, 54 49, 54 70 Z" />
    </svg>
  </div>
);
