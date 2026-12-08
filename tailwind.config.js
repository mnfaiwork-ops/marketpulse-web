/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,jsx}',
  ],
  theme: {
    extend: {
      colors: {
        sidebar: '#0E1116',
        accent: {
          DEFAULT: '#0D9373',
          hover: '#0B7A5F',
        },
        surface: '#F7F8FA',
        border: '#E5E7EB',
        muted: '#6B7280',
      },
      fontFamily: {
        ui: ['Inter', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
    },
  },
}
