/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        paper: '#F6F5F1',
        sidebar: '#F0EDE6',
        elevated: '#EFECE5',
        surface: '#FFFFFF',
        subtle: '#FAFAF7',
        ink: {
          DEFAULT: '#171614',
          secondary: '#57534E',
          muted: '#78716C',
        },
        jade: {
          DEFAULT: '#0F5132',
          hover: '#0B3D26',
          soft: '#ECF5F0',
        },
        crimson: {
          DEFAULT: '#B91C1C',
          hover: '#991B1B',
          soft: '#FEF2F2',
        },
        ochre: {
          DEFAULT: '#B45309',
          soft: '#FFFBEB',
        },
      },
      transitionTimingFunction: {
        sellomx: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};
