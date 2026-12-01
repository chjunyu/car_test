import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        carbon: {
          950: "#07090d",
          900: "#0d1118",
          800: "#151c27",
          700: "#202a3a",
        },
        gold: {
          400: "#e6c35c",
          500: "#d4af37",
          600: "#b89222",
        },
      },
    },
  },
  plugins: [],
};

export default config;
