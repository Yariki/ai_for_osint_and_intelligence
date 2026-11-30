<script setup lang="ts">
import { ref, watch } from 'vue'

import { ApiError } from '../api/client'
import ScopeEditor from '../components/ScopeEditor.vue'
import { type Project, type Scope, useProjectsStore } from '../stores/projects'

const props = defineProps<{ id: number }>()

const store = useProjectsStore()

const project = ref<Project | null>(null)
const scope = ref<Scope | null>(null)
const message = ref('')
const saved = ref(false)

watch(() => props.id, async (id, _, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  project.value = null
  scope.value = null
  message.value = ''
  saved.value = false
  try {
    const [loadedProject, loadedScope] = await Promise.all([store.fetchOne(id), store.fetchScope(id)])
    if (current) {
      project.value = loadedProject
      scope.value = loadedScope
    }
  } catch (caught) {
    if (!(caught instanceof ApiError)) throw caught
    if (current) message.value = caught.message
  }
}, { immediate: true })

function onSaved(newScope: Scope): void {
  scope.value = newScope
  saved.value = true
}
</script>

<template>
  <v-container>
    <v-alert v-if="message" type="error" class="mb-4">{{ message }}</v-alert>

    <template v-if="project && scope">
      <div class="d-flex align-center">
        <h1 class="text-h5">{{ project.name }}</h1>
        <v-spacer />
        <v-btn
          :to="{ name: 'workspace', params: { id: project.id } }"
          color="primary"
          variant="text"
          data-test="open-workspace"
        >
          Workspace
        </v-btn>
        <v-btn :to="{ name: 'scans', params: { id: project.id } }" color="primary" variant="text">
          Scans
        </v-btn>
        <v-btn
          :to="{ name: 'schedules', params: { id: project.id } }"
          color="primary"
          variant="text"
          data-test="open-schedules"
        >
          Schedules
        </v-btn>
      </div>
      <p class="mb-2">{{ project.description }}</p>
      <v-alert v-if="project.state === 'archived'" type="info" class="mb-4">
        This project is archived and read-only.
      </v-alert>

      <v-card v-if="project.state === 'active'" title="Authorized scope" class="mb-6">
        <v-card-text>
          <v-alert v-if="saved" type="success" class="mb-3">The scope was saved.</v-alert>
          <ScopeEditor
            :key="project.id"
            :project-id="project.id"
            :entries="scope.entries"
            @saved="onSaved"
          />
        </v-card-text>
      </v-card>

      <v-card title="Scope entries">
        <v-card-text>
          <p v-if="scope.entries.length === 0">No scope entries have been approved.</p>
          <v-table v-else density="compact">
            <caption class="d-sr-only">Approved scope entries for {{ project.name }}</caption>
            <thead>
              <tr>
                <th scope="col">Entry</th>
                <th scope="col">Type</th>
                <th scope="col">Start address</th>
                <th scope="col">End address</th>
                <th scope="col">Approved by</th>
                <th scope="col">Approved at</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="entry in scope.entries" :key="entry.id">
                <td><code>{{ entry.text }}</code></td>
                <td>{{ entry.kind === 'cidr' ? 'CIDR' : entry.kind }}</td>
                <td>{{ entry.start }}</td>
                <td>{{ entry.end }}</td>
                <td>{{ entry.approved_by }}</td>
                <td>
                  <time :datetime="entry.approved_at">
                    {{ new Date(entry.approved_at).toLocaleString() }}
                  </time>
                </td>
              </tr>
            </tbody>
          </v-table>
        </v-card-text>
      </v-card>
    </template>
  </v-container>
</template>
