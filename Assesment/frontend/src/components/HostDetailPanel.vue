<script setup lang="ts">
// Detail of the selected host: reachability evidence, open ports, enrichment
// with the dataset versions behind it, reverse DNS, and the timeline of the
// address across the scans of the project (FR-MAP-9).

import { computed, ref, useId, watch } from 'vue'

import { typeBackground, typeLabel } from '../deviceTypes'
import { useTraceroutesStore } from '../stores/traceroutes'
import { useWorkspaceStore } from '../stores/workspace'
import ClassificationCard from './ClassificationCard.vue'
import HostAnnotations from './HostAnnotations.vue'
import HostTimeline from './HostTimeline.vue'
import TracerouteDialog from './TracerouteDialog.vue'
import TracerouteHistory from './TracerouteHistory.vue'
import TracerouteHops from './TracerouteHops.vue'

const workspace = useWorkspaceStore()
const traceroutes = useTraceroutesStore()
const tracing = ref(false)
const activeTab = ref('evidence')
const panelId = useId()
const tabs = [
  { value: 'evidence', title: 'Reachability evidence' },
  { value: 'ports', title: 'Open ports' },
  { value: 'location', title: 'Registration and location' },
  { value: 'dns', title: 'Reverse DNS' },
  { value: 'type', title: 'Device type' },
  { value: 'notes', title: 'Tags and notes' },
  { value: 'traceroutes', title: 'Traceroutes' },
  { value: 'scans', title: 'Across scans' },
]
const panel = ref<{ $el: HTMLElement } | null>(null)
const panelTop = ref(0)

// Match the available space below the workspace controls. Use the document
// position so scrolling does not resize the panel under the pointer.
watch(panel, (card, _previous, onCleanup) => {
  if (!card) return
  const updateTop = () => {
    panelTop.value = card.$el.getBoundingClientRect().top + window.scrollY
  }
  updateTop()
  const observer = new ResizeObserver(updateTop)
  for (let element = card.$el.parentElement; element; element = element.parentElement) {
    observer.observe(element)
  }
  window.addEventListener('resize', updateTop)
  onCleanup(() => {
    observer.disconnect()
    window.removeEventListener('resize', updateTop)
  })
}, { flush: 'post' })

const openPorts = computed(() => {
  const host = workspace.selected
  if (!host) return []
  // IPv6 literals need brackets in URLs and in the IP:PORT label.
  const address = host.address.includes(':') ? `[${host.address}]` : host.address
  return host.open_ports.map((item) => ({
    ...item,
    link: item.port === 80 || item.port === 443
      ? {
          href: `${item.port === 443 ? 'https' : 'http'}://${address}:${item.port}`,
          label: `${address}:${item.port}`,
        }
      : null,
  }))
})

const webLinks = computed(() => openPorts.value.flatMap((item) => item.link ? [item.link] : []))

// The traceroute history belongs to the host that is open.
watch(
  () => [workspace.projectId, workspace.selected?.address] as const,
  ([projectId, address]) => {
    traceroutes.clear()
    if (projectId !== null && address) void traceroutes.fetchHistory(projectId, address)
  },
  { immediate: true },
)

const UNAVAILABLE = 'unavailable'

const PTR_STATUS: Record<string, string> = {
  no_name: 'The resolver has no name for this address.',
  failed: 'The lookup failed: the resolver did not answer.',
  disabled: 'Reverse DNS is switched off in this installation.',
}

/**
 * The rows of the enrichment table. A field whose dataset was missing or
 * stale is unknown, and is shown as "unavailable"; a field that the dataset
 * simply has no value for is shown as a dash.
 */
const enrichment = computed(() => {
  const found = workspace.selected?.enrichment
  if (!found) return []
  const missing = new Set(found.unavailable)
  const shown = (field: string, value: string | number | null | undefined): string =>
    missing.has(field) ? UNAVAILABLE : value === null || value === undefined ? '—' : String(value)

  const coordinates =
    found.latitude !== null && found.longitude !== null
      ? `${found.latitude.toFixed(4)}, ${found.longitude.toFixed(4)}`
      : null
  const source =
    found.organization_source === 'as_holder'
      ? ' (the AS holder: the registry has no record)'
      : found.organization_source === 'registry'
        ? ' (from the registry)'
        : ''
  return [
    { field: 'asn', label: 'ASN', value: shown('asn', found.asn) },
    { field: 'as_holder', label: 'AS holder (ISP)', value: shown('as_holder', found.as_holder) },
    {
      field: 'organization',
      label: 'Organization',
      value: shown('organization', found.organization) + (found.organization ? source : ''),
    },
    {
      field: 'network_name',
      label: 'Network name',
      value: shown('network_name', found.network_name),
    },
    { field: 'rir', label: 'Registry', value: shown('rir', found.rir?.toUpperCase()) },
    {
      field: 'registration_country',
      label: 'Registration country',
      value: shown('registration_country', found.registration_country),
    },
    { field: 'country', label: 'Country (approximate)', value: shown('country', found.country) },
    { field: 'city', label: 'City (approximate)', value: shown('city', found.city) },
    {
      field: 'location',
      label: 'Coordinates (approximate)',
      value: shown('location', coordinates),
    },
    {
      field: 'accuracy_radius_km',
      label: 'Accuracy radius',
      value: shown(
        'accuracy_radius_km',
        found.accuracy_radius_km === null ? null : `${found.accuracy_radius_km} km`,
      ),
    },
  ]
})

const versions = computed(() =>
  Object.entries(workspace.selected?.enrichment?.dataset_versions ?? {}).sort(([a], [b]) =>
    a.localeCompare(b),
  ),
)
</script>

<template>
  <v-card
    v-if="workspace.selected"
    ref="panel"
    class="host-detail"
    :style="{
      backgroundColor: typeBackground(workspace.selected.effective_type),
      '--host-detail-top': `${panelTop}px`,
    }"
    data-test="host-detail"
  >
    <template #title>
      <h2 class="host-detail__address">{{ workspace.selected.address }}</h2>
      <div v-if="webLinks.length" class="host-detail__links">
        <a
          v-for="link in webLinks"
          :key="link.href"
          :href="link.href"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="`Open ${link.href} in a new tab`"
        >
          {{ link.label }}
          <v-icon icon="mdi-open-in-new" size="14" aria-hidden="true" />
        </a>
      </div>
    </template>
    <template #subtitle>{{ typeLabel(workspace.selected.effective_type) }}</template>
    <template #append>
      <v-btn variant="text" size="small" @click="workspace.select(null)">Close</v-btn>
    </template>
    <v-tabs v-model="activeTab" class="host-detail__tabs" show-arrows aria-label="Host details">
      <v-tab
        v-for="tab in tabs"
        :id="`${panelId}-tab-${tab.value}`"
        :key="tab.value"
        :value="tab.value"
        :aria-controls="`${panelId}-panel-${tab.value}`"
      >
        {{ tab.title }}
      </v-tab>
    </v-tabs>
    <v-defaults-provider :defaults="{ VTable: { striped: 'even', fixedHeader: true } }">
      <v-card-text class="host-detail__sections">
        <section
          v-show="activeTab === 'evidence'"
          :id="`${panelId}-panel-evidence`"
          class="host-detail__section"
          role="tabpanel"
          :aria-labelledby="`${panelId}-tab-evidence`"
          tabindex="0"
        >
          <h3 class="host-detail__heading">
            <v-icon icon="mdi-access-point-network" size="20" aria-hidden="true" />
            Reachability evidence
          </h3>
          <p v-if="workspace.selected.evidence.length === 0">The host did not answer.</p>
          <v-table v-else density="compact">
            <thead>
              <tr>
                <th>Probe</th>
                <th>Reply received</th>
                <th>Round trip</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in workspace.selected.evidence" :key="item.probe" data-test="evidence">
                <td>{{ item.probe }}</td>
                <td>{{ new Date(item.at).toLocaleString() }}</td>
                <td>{{ item.rtt_ms.toFixed(1) }} ms</td>
              </tr>
            </tbody>
          </v-table>
        </section>

        <section
          v-show="activeTab === 'ports'"
          :id="`${panelId}-panel-ports`"
          class="host-detail__section"
          role="tabpanel"
          :aria-labelledby="`${panelId}-tab-ports`"
          tabindex="0"
        >
          <h3 class="host-detail__heading">
            <v-icon icon="mdi-ethernet" size="20" aria-hidden="true" />
            Open ports
          </h3>
          <p v-if="workspace.selected.open_ports.length === 0">No open port was found.</p>
          <template v-else>
            <v-table density="compact">
              <thead>
                <tr>
                  <th>Port</th>
                  <th>Nominal service</th>
                  <th>Link</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in openPorts" :key="item.port" data-test="port">
                  <td>{{ item.port }}/tcp</td>
                  <td>{{ item.nominal_service ?? '—' }}</td>
                  <td>
                    <a
                      v-if="item.link"
                      :href="item.link.href"
                      target="_blank"
                      rel="noopener noreferrer"
                      :aria-label="`Open ${item.link.href} in a new tab`"
                    >{{ item.link.label }}</a>
                    <span v-else>—</span>
                  </td>
                </tr>
              </tbody>
            </v-table>
            <p class="text-caption mt-2" data-test="nominal-note">
              The service name is the IANA assignment of the port number. It is nominal: no service
              was identified on the host.
            </p>
          </template>

          <p class="host-detail__counts" data-test="counts">
            Closed ports: {{ workspace.selected.closed_count }}. Filtered ports (no answer):
            {{ workspace.selected.filtered_count }}.
          </p>
        </section>

        <section
          v-show="activeTab === 'location'"
          :id="`${panelId}-panel-location`"
          class="host-detail__section"
          role="tabpanel"
          :aria-labelledby="`${panelId}-tab-location`"
          tabindex="0"
        >
          <h3 class="host-detail__heading">
            <v-icon icon="mdi-map-marker-outline" size="20" aria-hidden="true" />
            Registration and location
          </h3>
          <p v-if="!workspace.selected.enrichment" data-test="enrichment-none">
            Nothing was looked up for this host: it did not answer, or its scan is still running.
          </p>
          <template v-else>
            <v-table density="compact">
              <tbody>
                <tr v-for="row in enrichment" :key="row.field" :data-test="`enrichment-${row.field}`">
                  <th scope="row" class="text-left" style="width: 45%">{{ row.label }}</th>
                  <td :class="{ 'text-medium-emphasis font-italic': row.value === UNAVAILABLE }">
                    {{ row.value }}
                  </td>
                </tr>
              </tbody>
            </v-table>
            <p class="text-caption mt-2" data-test="location-note">
              The location is approximate: it is the centre of an area with the radius shown, not the
              place of the host.
              <template v-if="workspace.selected.enrichment.unavailable.length">
                "unavailable" means the dataset for the field was missing or out of date when the
                snapshot was made; enrichment can be run again from the list of scans.
              </template>
            </p>
            <p class="text-caption mt-2" data-test="dataset-versions">
              Snapshot {{ workspace.selected.enrichment.run }}, made
              {{ new Date(workspace.selected.enrichment.created_at).toLocaleString() }}. Datasets:
              <template v-if="versions.length === 0">none.</template>
              <template v-for="([name, version], index) in versions" :key="name">
                {{ index ? ', ' : '' }}{{ name }} {{ version }}
              </template>
            </p>
          </template>
        </section>

        <section
          v-show="activeTab === 'dns'"
          :id="`${panelId}-panel-dns`"
          class="host-detail__section"
          role="tabpanel"
          :aria-labelledby="`${panelId}-tab-dns`"
          tabindex="0"
        >
          <h3 class="host-detail__heading">
            <v-icon icon="mdi-dns-outline" size="20" aria-hidden="true" />
            Reverse DNS
          </h3>
          <p class="host-detail__dns" data-test="reverse-dns">
            <template v-if="workspace.selected.reverse_dns.names.length">
              {{ workspace.selected.reverse_dns.names.join(', ') }}
            </template>
            <template v-else-if="workspace.selected.reverse_dns.status">
              {{ PTR_STATUS[workspace.selected.reverse_dns.status] ?? 'No name.' }}
            </template>
            <template v-else>Not looked up.</template>
          </p>
        </section>

        <section
          v-show="activeTab === 'type'"
          :id="`${panelId}-panel-type`"
          class="host-detail__section"
          role="tabpanel"
          :aria-labelledby="`${panelId}-tab-type`"
          tabindex="0"
        >
          <h3 class="host-detail__heading">
            <v-icon icon="mdi-devices" size="20" aria-hidden="true" />
            Device type
          </h3>
          <ClassificationCard />
        </section>

        <section
          v-show="activeTab === 'notes'"
          :id="`${panelId}-panel-notes`"
          class="host-detail__section"
          role="tabpanel"
          :aria-labelledby="`${panelId}-tab-notes`"
          tabindex="0"
        >
          <h3 class="host-detail__heading">
            <v-icon icon="mdi-note-text-outline" size="20" aria-hidden="true" />
            Tags and notes
          </h3>
          <HostAnnotations />
        </section>

        <section
          v-show="activeTab === 'traceroutes'"
          :id="`${panelId}-panel-traceroutes`"
          class="host-detail__section"
          role="tabpanel"
          :aria-labelledby="`${panelId}-tab-traceroutes`"
          tabindex="0"
        >
          <div class="host-detail__section-header">
            <h3 class="host-detail__heading">
              <v-icon icon="mdi-routes" size="20" aria-hidden="true" />
              Traceroutes
            </h3>
            <v-spacer />
            <v-btn
              v-if="workspace.projectId !== null"
              size="small"
              variant="tonal"
              data-test="traceroute-open"
              @click="tracing = true"
            >
              Trace route
            </v-btn>
          </div>
          <TracerouteHistory class="host-detail__traceroute-history" />
          <TracerouteHops class="host-detail__traceroute-hops mt-3" />
          <TracerouteDialog
            v-if="workspace.projectId !== null"
            v-model="tracing"
            :project-id="workspace.projectId"
            :address="workspace.selected.address"
          />
        </section>

        <section
          v-show="activeTab === 'scans'"
          :id="`${panelId}-panel-scans`"
          class="host-detail__section"
          role="tabpanel"
          :aria-labelledby="`${panelId}-tab-scans`"
          tabindex="0"
        >
          <h3 class="host-detail__heading">
            <v-icon icon="mdi-history" size="20" aria-hidden="true" />
            Across scans
          </h3>
          <HostTimeline
            class="host-detail__timeline"
            :entries="workspace.selected.timeline"
            :current="workspace.selected.scan_id"
            :first-seen-at="workspace.selected.first_seen_at"
            :last-seen-at="workspace.selected.last_seen_at"
          />
        </section>
      </v-card-text>
    </v-defaults-provider>
  </v-card>
</template>

<style scoped>
.host-detail {
  display: flex;
  flex-direction: column;
  /* Below-the-fold panels still get usable space, capped at the viewport.
     A parent with an explicit height can constrain the panel further. */
  height: min(
    calc(100dvh - var(--v-layout-top, 64px) - 24px),
    max(360px, calc(100dvh - var(--host-detail-top, 0px) - 24px))
  );
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.host-detail :deep(.v-card-item),
.host-detail__tabs {
  flex-shrink: 0;
}

.host-detail__tabs {
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.host-detail__address {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 1.25rem;
  font-weight: 700;
  overflow-wrap: anywhere;
  white-space: normal;
}

.host-detail__links {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin-top: 4px;
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.5;
  overflow-wrap: anywhere;
  white-space: normal;
}

.host-detail__sections {
  flex: 1 1 0;
  min-height: 0;
  overflow: hidden;
}

.host-detail__section {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 16px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  background: rgba(var(--v-theme-surface), 0.75);
}

.host-detail__section > :not(.v-table),
.host-detail__timeline :deep(> :not(.v-table)) {
  flex-shrink: 0;
}

.host-detail__section > .host-detail__timeline {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
}

.host-detail__traceroute-history {
  max-height: 180px;
  overflow: auto;
  overscroll-behavior: contain;
}

.host-detail__traceroute-hops :deep(.v-table) {
  /* Size the table from the panel's free space, independent of the hop count. */
  contain: size;
}

.host-detail__heading {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  font-size: 0.8125rem;
  font-weight: 700;
  line-height: 1.5;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.host-detail__heading .v-icon {
  flex-shrink: 0;
  color: rgb(var(--v-theme-primary));
}

.host-detail__section-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.host-detail__section-header .host-detail__heading {
  margin-bottom: 0;
}

.host-detail__counts {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  font-weight: 600;
}

.host-detail__dns {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  overflow-wrap: anywhere;
}

.host-detail :deep(.v-table) {
  flex: 0 1 auto;
  min-height: min(120px, 25dvh);
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 6px;
  background-color: transparent;
}

.host-detail :deep(.v-table__wrapper) {
  overscroll-behavior: contain;
}

.host-detail :deep(.v-table > .v-table__wrapper > table > :is(thead, tbody) > tr > :is(th, td)) {
  padding-block: 6px;
}

.host-detail :deep(.v-table > .v-table__wrapper > table > thead > tr > th),
.host-detail :deep(.v-table > .v-table__wrapper > table > tbody > tr > th) {
  font-weight: 700;
}

.host-detail :deep(.v-table > .v-table__wrapper > table > thead) {
  background: rgba(var(--v-theme-on-surface), 0.06);
}

@media (max-width: 600px) {
  .host-detail__section {
    padding: 12px;
  }
}
</style>
