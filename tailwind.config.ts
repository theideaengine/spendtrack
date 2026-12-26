import type { Config } from "tailwindcss";

// Coastline: deep navy panels, one coral accent. The same values are the CSS variables in src/app/globals.css.
const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        page: "#0a2236",
        panel: "#0f2d47",
        raise: "#15395a",
        ink: {
          DEFAULT: "#eef5fa",
          soft: "#d3e0ea",
          muted: "#b0c3d3",
        },
        coral: {
          DEFAULT: "#ffa88c",
          deep: "#bf4522",
          soft: "#ffb9a2",
          ink: "#2a1208",
        },
        mint: {
          DEFAULT: "#6ee0c4",
          light: "#9be8d6",
        },
        sea: {
          DEFAULT: "#8fc3e6",
          deep: "#b4d6f0",
          light: "#b4d6f0",
        },
        warn: "#f2c46b",
        line: "#2a4a66",
        // Money semantics: income / positive is mint, spent is coral.
        accent: {
          green: "#6ee0c4", // income / positive / on-track
          "green-light": "#9be8d6",
          purple: "#8fc3e6", // sea, secondary
          cyan: "#8fc3e6",
          red: "#ff8f7a", // negative
          orange: "#ffa88c", // spent / discretionary
        },
      },
      fontFamily: {
        display: ["var(--font-body)", "system-ui", "sans-serif"],
        sans: ["var(--font-body)", "system-ui", "sans-serif"],
      },
      boxShadow: {
        soft: "0 10px 30px rgba(0,10,24,0.3)",
        lift: "0 18px 40px rgba(0,10,24,0.45)",
      },
      borderRadius: {
        xl2: "20px",
      },
    },
  },
  plugins: [],
};

export default config;
