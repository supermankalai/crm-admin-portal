/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      // The app's colours: CSS variables in src/global.css, Dark or Light (see src/lib/tokens.ts).
      // Each gym's own colour is applied at runtime (useBrand), never as a class.
      colors: {
        page: "var(--page)",
        card: "var(--card)",
        subtle: "var(--subtle)",
        line: "var(--line)",
        ink: "var(--ink)",
        muted: "var(--muted)",
        tabbar: "var(--tabbar)",
        good: "var(--good)",
        warn: "var(--warn)",
        bad: "var(--bad)",
        badge: "var(--badge)",
        "good-soft": "var(--good-soft)",
        "warn-soft": "var(--warn-soft)",
        "bad-soft": "var(--bad-soft)",
      },
      fontFamily: { sans: ["PlusJakartaSans"] },
    },
  },
  plugins: [],
};
