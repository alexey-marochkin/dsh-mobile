import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('registers one Mobile component with the integrated question-card effect', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  expect(read('../cordis.patch.yml').match(/^    - id: .+$/gm)).toEqual(['    - id: mobile-access'])
  expect(read('../src/client.ts')).toContain('ctx.effect(installQuestionFixes,')
})
