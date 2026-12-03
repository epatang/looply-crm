import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        primary: {
          DEFAULT: "var(--primary)",
          foreground: "var(--primary-foreground)",
        },
        destructive: {
          DEFAULT: "var(--destructive)",
          foreground: "var(--destructive-foreground)",
        },
        secondary: {
          DEFAULT: "var(--secondary)",
          foreground: "var(--secondary-foreground)",
        },
        muted: {
          DEFAULT: "var(--muted)",
          foreground: "var(--muted-foreground)",
        },
        accent: {
          DEFAULT: "var(--accent)",
          foreground: "var(--accent-foreground)",
        },
        border: "var(--border)",
        input: "var(--input)",
        ring: "var(--ring)",
        /** LOOPLY brand emerald — 500 = primary (#10B981), 600 = deep emerald (#059669) */
        brand: {
          50: "#ECFDF5",
          100: "#D1FAE5",
          200: "#A7F3D0",
          300: "#6EE7B7",
          400: "#34D399",
          500: "#10B981",
          600: "#059669",
          700: "#047857",
          800: "#065F46",
          900: "#064E3B",
          950: "#022C22",
        },
        /** near-black for headings/numbers, gray for supporting text */
        ink: { DEFAULT: "#111827", soft: "#374151", muted: "#6B7280" },
        sidebar: "#0B1220",
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        mono: ["var(--font-geist-mono)", "ui-monospace", "monospace"],
      },
      backdropBlur: {
        xs: "2px",
      },
      boxShadow: {
        xs: "0 1px 2px rgba(24,20,50,0.05)",
        glow: "0 0 0 1px rgba(0,168,120,0.25), 0 10px 30px -10px rgba(0,168,120,0.55)",
        card: "0 1px 2px rgba(17,24,39,0.04), 0 8px 24px -14px rgba(17,24,39,0.14)",
        "card-hover": "0 2px 4px rgba(17,24,39,0.05), 0 22px 40px -18px rgba(17,24,39,0.22), 0 0 0 1px rgba(0,168,120,0.12)",
      },
    },
  },
  plugins: [],
};

export default config;
