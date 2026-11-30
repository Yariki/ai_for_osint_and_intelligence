import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, expect, test } from 'vitest'

import vuetify from '../plugins/vuetify'
import { stubApi } from '../test-setup'
import ProjectDetailView from './ProjectDetailView.vue'

const project = { id: 1, name: 'Edge', state: 'active' }
const first = {
  id: 4, project_id: 1, kind: 'cidr', text: '8.8.8.0/24', start: '8.8.8.0', end: '8.8.8.255',
  account_id: 1, approved_by: 'Alice', approved_at: '2026-11-15T10:00:00Z',
}
const next = {
  ...first, id: 5, kind: 'address', text: '1.1.1.1', start: '1.1.1.1', end: '1.1.1.1',
  account_id: 2, approved_by: 'Bob', approved_at: '2026-11-16T10:00:00Z',
}

function mountProject() {
  return mount(ProjectDetailView, {
    props: { id: project.id },
    global: { plugins: [createPinia(), vuetify] },
    attachTo: document.body,
  })
}

afterEach(() => { document.body.innerHTML = '' })

test('a new approval appends a row to the project table and leaves the earlier approval visible', async () => {
  const calls = stubApi({
    'GET /projects/1': { body: project },
    'GET /projects/1/scope': { body: { entries: [first] } },
    'POST /projects/1/scope': { body: { entries: [first, next] } },
  })
  const view = mountProject()
  try {
    await flushPromises()
    expect(view.findAll('tbody tr')).toHaveLength(1)
    expect(view.text()).not.toContain('Scope history')
    await view.get('[data-test="scope-row"] input').setValue(next.text)
    await view.get('[data-test="scope-save"]').trigger('click')
    await flushPromises()
    document.querySelector<HTMLInputElement>('[data-test="attest-check"] input')!.click()
    await flushPromises()
    document.querySelector<HTMLButtonElement>('[data-test="attest-confirm"]')!.click()
    await flushPromises()

    expect(calls.map((call) => call.key)).toEqual([
      'GET /projects/1', 'GET /projects/1/scope', 'POST /projects/1/scope',
    ])
    expect(calls[2]?.body).toEqual({ entries: [next.text], authorized: true })
    const rows = view.findAll('tbody tr')
    expect(rows.map((row) => row.get('code').text())).toEqual([first.text, next.text])
    expect(rows.map((row) => row.get('time').attributes('datetime'))).toEqual([
      first.approved_at, next.approved_at,
    ])
    expect(rows[0]?.text()).toContain(first.approved_by)
    expect(rows[1]?.text()).toContain(next.approved_by)
  } finally {
    view.unmount()
  }
})

test('an archived project shows its saved ranges read-only', async () => {
  stubApi({
    'GET /projects/1': { body: { ...project, state: 'archived' } },
    'GET /projects/1/scope': { body: { entries: [first] } },
  })
  const view = mountProject()
  try {
    await flushPromises()
    expect(view.get('tbody tr').text()).toContain(first.text)
    expect(view.find('[data-test="scope-save"]').exists()).toBe(false)
    expect(view.find('[data-test="scope-edit"]').exists()).toBe(false)
  } finally {
    view.unmount()
  }
})
