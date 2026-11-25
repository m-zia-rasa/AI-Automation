/** Colors are RGB channel variables so opacity modifiers (bg-gold/20) work in both themes. Same brand as the Zeb Hazaragi shop. */
const c = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: c("bg"),
        bg2: c("bg2"),
        card: c("card"),
        fg: c("fg"),
        mute: c("mute"),
        line: c("line"),
        gold: c("gold"),
        goldsoft: c("goldsoft"),
        crimson: c("crimson"),
        turq: c("turq"),
      },
      fontFamily: {
        sans: ["var(--font-body)"],
        display: ["var(--font-display)"],
      },
    },
  },
  plugins: [],
};
