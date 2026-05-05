import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#0c0c0d",
        paper: "#0f1011",
        line: "#27272a",
      },
    },
  },
  plugins: [],
};
export default config;
