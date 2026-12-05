import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import yaml from 'js-yaml'

// Inspect configuration without evaluating trusted deployment expressions.
const schema = yaml.DEFAULT_SCHEMA.extend([new yaml.Type('tag:yaml.org,2002:js', {
  kind: 'scalar', construct: value => ({ expression: value }),
})])
const readYaml = url => yaml.load(readFileSync(url, 'utf8'), { schema })

test('pinned SDK profile exposes no shell, filesystem or delegation tools', () => {
  const manifest = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)))
  for (const [name, version] of Object.entries(manifest.dependencies)) {
    if (name.startsWith('@deepseek-ai/dsh-')) assert.equal(version, '0.2.1-rc.3')
  }
  const base = readYaml(new URL('./node_modules/@deepseek-ai/dsh-sdk-minimal/cordis.patch.yml', import.meta.url))
  const patches = readYaml(new URL('./cordis-sdk.yml', import.meta.url))
  const rows = new Map(base[0].insert.map(row => [row.id, row]))
  for (const patch of patches) {
    if (patch.insert) {
      for (const row of patch.insert) {
        assert.ok(!rows.has(row.id), `Duplicate plugin ${row.id}`)
        rows.set(row.id, row)
      }
    } else {
      assert.ok(rows.has(patch.id), `Unknown upstream plugin ${patch.id}`)
      rows.set(patch.id, { ...rows.get(patch.id), ...patch })
    }
  }
  const enabled = [...rows.values()].filter(row => row.disabled !== true)
  for (const row of enabled) {
    assert.ok(!/dsh-(tool-(?!call-timeout-policy)|terminal|subagent|skill|goal|base|session-telemetry)/.test(row.name), row.name)
  }
  assert.equal(rows.get('sdk-jsonrpc-server').config.maxTokensAsSuccess, false)
  assert.equal(rows.get('sandbox-policy').config.mode, 'read-only')
  assert.equal(rows.get('system-prompt').config.includeHarnessIdentity, false)
  assert.equal(rows.get('llm-deepseek').disabled, true)
  assert.deepEqual(Object.keys(rows.get('llm-pi-ai').config.providers), ['jianlian-model'])
  assert.deepEqual(enabled.filter(r => r.name.endsWith('dsh-mcp-client')).map(r => r.config.serverName).sort(), ['longbridge', 'web', 'ziwei'])
})
