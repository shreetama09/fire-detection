/** @type {import('tailwindcss').Config} */
module.exports = {
  // This array tells Tailwind to scan all .html, .js, .ts, .jsx, and .tsx files
  // inside your 'src' directory for utility classes.
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}", // <--- THIS IS THE CRITICAL LINE
  ],
  theme: {
    extend: {},
  },
  plugins: [],
}