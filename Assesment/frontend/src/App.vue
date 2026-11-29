<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useTheme } from 'vuetify'

import AlertIndicator from './components/AlertIndicator.vue'
import { useEventStream } from './composables/useEventStream'
import { useSessionStore } from './stores/session'
import { saveThemePreference, type ThemePreference } from './theme'

const session = useSessionStore()
const router = useRouter()
const theme = useTheme()
const themePreference = computed(() => theme.isSystem.value ? 'system' : theme.global.name.value)
const themeOptions: Array<{ value: ThemePreference; title: string; icon: string }> = [
  { value: 'light', title: 'Light', icon: 'mdi-weather-sunny' },
  { value: 'dark', title: 'Dark', icon: 'mdi-weather-night' },
  { value: 'system', title: 'System', icon: 'mdi-theme-light-dark' },
]
const themeLabel = computed(() =>
  `Color theme: ${themeOptions.find((option) => option.value === themePreference.value)?.title}`,
)

function changeTheme(preference: ThemePreference): void {
  theme.change(preference)
  saveThemePreference(preference)
}

async function logout(): Promise<void> {
  // The live stream belongs to the session.
  useEventStream().close()
  await session.logout()
  await router.push({ name: 'login' })
}
</script>

<template>
  <v-app>
    <v-app-bar title="Network Discovery Map">
      <template #append>
        <v-menu>
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              icon="mdi-theme-light-dark"
              :aria-label="themeLabel"
              :title="themeLabel"
              data-test="theme-menu"
            />
          </template>
          <v-list aria-label="Color theme" density="compact">
            <v-list-item
              v-for="option in themeOptions"
              :key="option.value"
              :title="option.title"
              :prepend-icon="option.icon"
              :append-icon="themePreference === option.value ? 'mdi-check' : undefined"
              :active="themePreference === option.value"
              :data-test="`theme-${option.value}`"
              @click="changeTheme(option.value)"
            />
          </v-list>
        </v-menu>
      </template>
      <template v-if="session.isAuthenticated">
        <v-btn :to="{ name: 'projects' }" variant="text">Projects</v-btn>
        <v-btn :to="{ name: 'audit' }" variant="text">Audit log</v-btn>
        <v-btn :to="{ name: 'datasets' }" variant="text">Datasets</v-btn>
        <v-spacer />
        <AlertIndicator />
        <span class="mx-4" data-test="username">{{ session.username }}</span>
        <v-btn :to="{ name: 'password' }" variant="text">Password</v-btn>
        <v-btn variant="text" data-test="logout" @click="logout">Log out</v-btn>
      </template>
    </v-app-bar>
    <v-main>
      <router-view />
    </v-main>
  </v-app>
</template>
