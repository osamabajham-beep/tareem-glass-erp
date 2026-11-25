/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 50:'#f6f8fa', 100:'#eceff3', 200:'#d7dde5', 300:'#b3bec9', 400:'#7f8d9b', 500:'#5b6a79', 600:'#45525f', 700:'#364049', 800:'#232c34', 900:'#131c24', 950:'#0a1218' },
        brand: { 50:'#edf7f4', 100:'#d3ece4', 200:'#a8dacd', 300:'#75c1af', 400:'#48a390', 500:'#2d8577', 600:'#1f6b60', 700:'#1a554e', 800:'#164440', 900:'#123936', 950:'#072220' },
        gold: { 400:'#d9b26a', 500:'#c99b46', 600:'#ab7d2f' },
      },
      fontFamily: { sans: ['Cairo', 'Tajawal', 'Segoe UI', 'system-ui', 'sans-serif'], num: ['Cairo','monospace'] },
      boxShadow: {
        card: '0 1px 2px rgba(16,24,40,.04), 0 1px 3px rgba(16,24,40,.06)',
        lift: '0 10px 30px -12px rgba(16,24,40,.18)',
      },
    },
  },
  plugins: [],
}
