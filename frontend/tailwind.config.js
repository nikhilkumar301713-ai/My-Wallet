/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Inter", "Segoe UI", "system-ui", "sans-serif"] },
      colors: {
        primary: {
          50: "#ecfdf5", 100: "#d1fae5", 200: "#a7f3d0", 300: "#6ee7b7",
          400: "#34d399", 500: "#10b981", 600: "#047857", 700: "#066049",
          800: "#06513e", 900: "#063f33",
        },
      },
      boxShadow: { soft: "0 3px 12px #0f172a0d", softLg: "0 16px 44px #0f172a1a" },
    },
  },
  plugins: [],
};
