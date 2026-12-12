import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TV Europabad Marbach",
    short_name: "TV Marbach",
    start_url: "/verein",
    display: "standalone",
    theme_color: "#175839",
    background_color: "#f7faf6",
    icons: [192, 512].map((size) => ({
      src: "/app-icon/" + size,
      sizes: size + "x" + size,
      type: "image/png",
    })),
  };
}
