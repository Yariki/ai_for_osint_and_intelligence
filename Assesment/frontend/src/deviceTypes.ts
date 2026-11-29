// The device types of classification ruleset 1 (FR-CLS-1), with their labels.
// The server checks an override against the ruleset; this list only names the
// choices. "unknown" is what the ruleset says below its confidence threshold.

const UNKNOWN_COLOR = '#607d8b'

export const DEVICE_TYPES: Array<{ value: string; title: string; color: string }> = [
  { value: 'router', title: 'Router', color: '#1976d2' },
  { value: 'gateway', title: 'Gateway, firewall or VPN endpoint', color: '#ef6c00' },
  { value: 'dns_server', title: 'DNS server', color: '#7b1fa2' },
  { value: 'camera', title: 'IP camera or DVR', color: '#c2185b' },
  { value: 'server', title: 'Server', color: '#2e7d32' },
  { value: 'unknown', title: 'Unknown', color: UNKNOWN_COLOR },
]

/** A subtle tint shared by host rows and details, with a neutral fallback. */
export function typeBackground(value: string | null | undefined): string {
  const color = DEVICE_TYPES.find((type) => type.value === value)?.color ?? UNKNOWN_COLOR
  return `color-mix(in srgb, ${color} var(--v-device-tint, 12%), rgb(var(--v-theme-surface)))`
}

export const SUB_ROLES: Record<string, string> = {
  web: 'web',
  mail: 'mail',
  database: 'database',
  remote_access: 'remote access',
  file: 'file',
}

export function typeLabel(value: string | null | undefined): string {
  if (!value) return '—'
  return DEVICE_TYPES.find((type) => type.value === value)?.title ?? value
}
