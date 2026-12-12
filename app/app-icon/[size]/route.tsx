import { ImageResponse } from "next/og";
export async function GET(
  _: Request,
  context: { params: Promise<{ size: string }> },
) {
  const size = (await context.params).size === "512" ? 512 : 192;
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: "100%",
        height: "100%",
        color: "#e5ff78",
        background: "#175839",
        fontSize: size / 2,
        fontWeight: 700,
      }}
    >
      TV
    </div>,
    { width: size, height: size },
  );
}
