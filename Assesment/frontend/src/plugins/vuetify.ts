import '@mdi/font/css/materialdesignicons.css'
import 'vuetify/styles'

import { createVuetify } from 'vuetify'

import '../styles/theme.css'
import { readThemePreference } from '../theme'

// Components and directives are imported on demand by vite-plugin-vuetify.
export default createVuetify({
  theme: {
    defaultTheme: readThemePreference(),
    themes: {
      light: {
        dark: false,
        colors: { background: '#f5f7fa', surface: '#ffffff', primary: '#1867c0' },
        variables: { 'device-tint': '12%', 'selected-tint': '16%' },
      },
      dark: {
        dark: true,
        colors: { background: '#121820', surface: '#1e2530', primary: '#90caf9' },
        variables: { 'device-tint': '20%', 'selected-tint': '24%' },
      },
    },
  },
})
