/** @type {import('tailwindcss').Config} */
const rgb = (name) => `rgb(var(--rgb-${name}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: rgb("bg"),
        panel: rgb("panel"),
        card: rgb("card"),
        fill: rgb("fill"),
        fill2: rgb("fill2"),
        line: rgb("line"),
        ink: rgb("ink"),
        dim: rgb("dim"),
        accent: rgb("accent"),
        "on-accent": rgb("on-accent"),
        tint: "var(--tint)",
        warn: rgb("warn"),
        good: rgb("good"),
        bad: rgb("bad"),
      },
      fontFamily: { sans: ["var(--font-sans)", "system-ui", "sans-serif"] },
      transitionTimingFunction: { out: "cubic-bezier(0.23,1,0.32,1)" },
    },
  },
  plugins: [],
};
