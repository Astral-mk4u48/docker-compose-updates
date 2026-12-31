import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "Git-Driven Docker Compose Updates Workbench";
export const size = { width: 1200, height: 630 };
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
          padding: "64px",
          backgroundColor: "#F7F9FB",
          color: "#121821",
          fontFamily: "sans-serif",
          borderTop: "8px solid #0F4C81",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "10px",
              backgroundColor: "#0F4C81",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#FFFFFF",
              fontSize: "22px",
              fontWeight: 700,
            }}
          >
            DC
          </div>
          <span style={{ fontSize: "24px", fontWeight: 600, color: "#586475" }}>
            docker-compose-updates
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "920px" }}>
          <div style={{ fontSize: "54px", fontWeight: 700, lineHeight: 1.12, letterSpacing: "-0.02em" }}>
            Git-Driven Docker Compose Updates
          </div>
          <div style={{ fontSize: "26px", color: "#586475", lineHeight: 1.4 }}>
            Parse compose manifests, detect container image bumps, generate unified git diffs,
            pull requests, Renovate rules, and Keep a Changelog release notes.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: "24px",
            fontSize: "20px",
            color: "#0F4C81",
            fontWeight: 600,
          }}
        >
          <span>compose.yaml diff</span>
          <span>/</span>
          <span>PR generator</span>
          <span>/</span>
          <span>Keep a Changelog</span>
          <span>/</span>
          <span>renovate.json</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
