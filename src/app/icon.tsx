import { ImageResponse } from "next/og";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          alignItems: "center",
          background: "#0c0e12",
          display: "flex",
          height: "100%",
          justifyContent: "center",
          width: "100%",
        }}
      >
        <div
          style={{
            border: "2px solid white",
            borderLeftWidth: 0,
            borderRadius: 2,
            height: 8,
            transform: "rotate(45deg) translate(-1px, -1px)",
            width: 5,
          }}
        />
      </div>
    ),
    { ...size },
  );
}
