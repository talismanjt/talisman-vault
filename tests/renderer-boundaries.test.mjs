import assert from 'node:assert/strict'
import test from 'node:test'
import { ESLint } from 'eslint'

const eslint = new ESLint()

async function violations(code, filePath = 'src/modules/today/example.tsx') {
  const [result] = await eslint.lintText(code, { filePath })
  assert.equal(result.fatalErrorCount, 0)
  return result.messages.filter(message => message.ruleId === 'vault/boundaries').length
}

test('features can reach public entries, own helpers and shared controls only', async () => {
  assert.equal(await violations(`
    import '@/modules/videos'
    import './records'
    import { Button } from '@/components/ui/button'
    export const item = <Button>Open</Button>
  `), 0)
  assert.equal(await violations(`
    import 'radix-ui'
    export * from '@radix-ui/react-dialog'
    import '../videos/preferences'
    export { VideoCard } from '@/modules/videos/video-library'
    void import('@/modules/library/details')
  `), 5)
  assert.equal(await violations("import 'radix-ui'", 'src/components/ui/example.tsx'), 0)
})

test('native controls need an explicit exception at their owning screen', async () => {
  const appearance = 'src/modules/settings/appearance.tsx'
  const pickers = 'const pickers = <><input type="range"/><input type="file"/></>'
  assert.equal(await violations(pickers, appearance), 0)
  assert.equal(await violations(pickers), 2)
  assert.equal(await violations('const field = <input type="text"/>', appearance), 1)
  assert.equal(await violations('const bad = <><button/><select/><textarea/><div role="switch"/><dialog/></>'), 5)
  const results = await eslint.lintFiles(['src'])
  assert.deepEqual(results.flatMap(result => result.messages
    .filter(message => message.ruleId === 'vault/boundaries')
    .map(message => `${result.filePath}:${message.line} ${message.message}`)), [])
})
