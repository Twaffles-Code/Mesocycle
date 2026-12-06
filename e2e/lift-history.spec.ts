// The previous-set line on the logger: it should compare like with like when a lift
// is done on two days in different rep ranges, and tapping it shows the lift's history.
import { expect, test } from '@playwright/test'
import { makeBackup } from '../src/domain/backup'
import { logSet } from '../src/domain/logging'
import { createMeso } from '../src/domain/meso'
import type { Meso, MesoPlan } from '../src/domain/types'

// Leg press twice a week: heavy 8-12 on Lower 1, light 15-20 on Lower 2.
const plan: MesoPlan = {
  name: 'Mass',
  units: 'lb',
  trainingWeeks: 4,
  days: [
    { name: 'Lower 1', exercises: [{ name: 'Leg Press', sets: [1, 2, 3].map(() => ({ targetReps: '8-12', targetRir: '1-2', targetWeight: null })) }] },
    { name: 'Lower 2', exercises: [{ name: 'Leg Press', sets: [1, 2, 3].map(() => ({ targetReps: '15-20', targetRir: '1-2', targetWeight: null })) }] },
  ],
}

function logDay(meso: Meso, week: number, day: number, sets: [number, number, number][]): Meso {
  const w = meso.weeks[week]!
  const d = w.days[day]!
  const ex = d.exercises[0]!
  return sets.reduce(
    (m, [weight, reps, rir], i) => logSet(m, { weekId: w.id, dayId: d.id, exerciseId: ex.id, setId: ex.sets[i]!.id }, { weight, reps, rir }),
    meso,
  )
}

/** Last meso with four logged weeks of both days, and a fresh one starting now. */
function mesos(): { old: Meso; fresh: Meso } {
  let old = createMeso({ ...plan, name: 'Mass 3' }, new Date('2026-10-17T12:00:00Z'))
  for (let w = 0; w < 4; w++) {
    old = logDay(old, w, 0, [[360 + Math.min(w, 1) * 45, 12, 2], [405, 12 - w, 2], [405, 10 - w, 0]])
    old = logDay(old, w, 1, [[360, 20, 3], [360, 15 + w, 2], [w === 0 ? 315 : 360, 15 + w, 2]])
  }
  const fresh = createMeso({ ...plan, name: 'Mass 4' }, new Date('2026-11-29T12:00:00Z'))
  return { old, fresh }
}

test('the previous set matches the rep range, and tapping it shows the history', async ({ page }) => {
  const { old, fresh } = mesos()

  // Load the data the way you would: restore a backup on the Data screen.
  await page.goto('/#/data')
  page.on('dialog', (d) => void d.accept())
  await page.locator('input[type=file][accept*="json"]').first().setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(makeBackup([old, fresh]))),
  })
  await expect(page.getByText('Restored: 2 added')).toBeVisible()

  // Week 1 · Lower 2 · Leg Press in the new meso: the 15-20 day.
  const week = fresh.weeks[0]!
  const day = week.days[1]!
  await page.goto(`/#/m/${fresh.id}/w/${week.id}/d/${day.id}/x/${day.exercises[0]!.id}`)

  // Last meso's Lower 2 (360 × 20), not its Lower 1 (405 × 12).
  const previous = page.getByRole('button', { name: /Mass 3 · Week 4 · Lower 2: 360 lb × 20/ })
  await expect(previous).toBeVisible()

  await previous.click()
  const history = page.locator('.lift-history')
  await expect(history.locator('li')).toHaveCount(4) // the four 15-20 sessions
  await expect(history.locator('li.current')).toContainText('Mass 3 · Week 4 · Lower 2')
  await expect(page).toHaveScreenshot('history-this-range.png', { fullPage: true })

  // "All" adds the 8-12 day in between: 8 sessions, shown 6 at a time.
  await page.getByRole('radio', { name: 'All' }).click()
  await expect(history.locator('li')).toHaveCount(6)
  await expect(history.locator('li').nth(1)).toContainText('Mass 3 · Week 4 · Lower 1')
  await expect(page).toHaveScreenshot('history-all.png', { fullPage: true })
  await page.getByRole('button', { name: 'Show older (2)' }).click()
  await expect(history.locator('li')).toHaveCount(8)
})
