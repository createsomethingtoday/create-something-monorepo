/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './src/**/*.{html,js,svelte,ts}',
    '../canon/src/**/*.{svelte,js,ts}'
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-performance-sans)'],
        serif: ['var(--font-performance-serif)'],
        mono: ['var(--font-performance-mono)'],
      },
    },
  },
  plugins: [],
};
