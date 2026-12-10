import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#14161a",
        paper: "#fbfaf7",
        ok: { 50: "#ecfdf3", 100: "#d1fadf", 500: "#12b76a", 700: "#027a48" },
        warn: { 50: "#fffaeb", 100: "#fef0c7", 500: "#f79009", 700: "#b54708" },
        miss: { 50: "#fef3f2", 100: "#fee4e2", 500: "#f04438", 700: "#b42318" },
      },
      fontFamily: { sans: ["var(--font-sans)", "system-ui", "sans-serif"], serif: ["var(--font-serif)", "Georgia", "serif"] },
    },
  },
  plugins: [],
};
export default config;
