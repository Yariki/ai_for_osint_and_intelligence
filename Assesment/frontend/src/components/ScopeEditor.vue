<script setup lang="ts">
import { ref } from 'vue'

import { ApiError } from '../api/client'
import { type Scope, useProjectsStore } from '../stores/projects'
import AttestationDialog from './AttestationDialog.vue'

const props = defineProps<{ projectId: number; entries: Scope['entries'] }>()
const emit = defineEmits<{ saved: [scope: Scope] }>()

const store = useProjectsStore()

const editing = ref(false)
const rows = ref<string[]>([''])
/** Server rejections by row index. */
const rowErrors = ref<Record<number, string>>({})
/** Rejections that concern no single entry, such as the scope ceiling. */
const generalErrors = ref<string[]>([])
const attesting = ref(false)
const busy = ref(false)

function setEditMode(edit: boolean): void {
  editing.value = edit
  rows.value = edit ? props.entries.map((entry) => entry.text) : ['']
  rowErrors.value = {}
  generalErrors.value = []
}

function addRow(): void {
  rows.value.push('')
}

function removeRow(index: number): void {
  rows.value.splice(index, 1)
  // Row numbers have shifted; the old rejections no longer point at the right rows.
  rowErrors.value = {}
}

async function save(): Promise<void> {
  busy.value = true
  rowErrors.value = {}
  generalErrors.value = []
  try {
    const scope = await store.saveScope(
      props.projectId, [...rows.value], true, editing.value ? 'replace' : 'add',
    )
    setEditMode(false)
    emit('saved', scope)
  } catch (caught) {
    if (!(caught instanceof ApiError)) throw caught
    if (caught.details.length === 0) generalErrors.value.push(caught.message)
    for (const detail of caught.details) {
      const match = /^entries\.(\d+)$/.exec(detail.field ?? '')
      if (match) rowErrors.value[Number(match[1])] = detail.message
      else generalErrors.value.push(detail.message)
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div>
    <v-alert
      v-for="(message, index) in generalErrors"
      :key="index"
      type="error"
      class="mb-3"
      data-test="scope-error"
    >
      {{ message }}
    </v-alert>

    <p v-if="editing && rows.length === 0" class="mb-3">Saving will clear the project scope.</p>

    <div v-for="(_, index) in rows" :key="index" class="d-flex align-start" data-test="scope-row">
      <v-text-field
        v-model="rows[index]"
        :label="`Entry ${index + 1}`"
        placeholder="203.0.114.7, 198.52.0.0/24 or 198.52.0.10-198.52.0.20"
        density="compact"
        :disabled="busy"
        :error-messages="rowErrors[index]"
      />
      <v-btn
        v-if="editing || rows.length > 1"
        :disabled="busy"
        class="ml-2"
        variant="text"
        data-test="scope-remove"
        @click="removeRow(index)"
      >
        Remove
      </v-btn>
    </div>

    <div class="d-flex flex-wrap ga-2 mt-2">
      <v-btn :disabled="busy" data-test="scope-add" @click="addRow">Add entry</v-btn>
      <v-btn
        color="primary"
        :loading="busy"
        :disabled="!editing && rows.every((entry) => !entry)"
        data-test="scope-save"
        @click="attesting = true"
      >
        {{ editing ? 'Save changes' : 'Authorize entries' }}
      </v-btn>
      <v-btn
        v-if="entries.length || editing"
        variant="text"
        :disabled="busy"
        data-test="scope-edit"
        @click="setEditMode(!editing)"
      >
        {{ editing ? 'Cancel editing' : 'Edit saved entries' }}
      </v-btn>
    </div>

    <AttestationDialog v-model="attesting" :entries="rows" :replace="editing" @confirm="save" />
  </div>
</template>
