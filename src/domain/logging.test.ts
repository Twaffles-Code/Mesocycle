import { describe, expect, it } from 'vitest'
import { createMeso, exerciseProgress } from './meso'
import {
  liftHistory,
  logSet,
  nextExercise,
  nextPendingSetIndex,
  previousPerformance,
  resetSet,
  setDayNotes,
  setDaySkipped,
  setExerciseSkipped,
  skipSet,
  suggestedEntry,
  type SetRef,
} from './logging'
import { makeBackup, parseBackup } from './backup'
import { plan } from './testFixtures'
import { performed } from '../ui/format'
import type { Meso, MesoPlan } from './types'

/** Ref to set `s` of exercise `e` on day `d` of week `w`. */
function ref(meso: Meso, w: number, d: number, e: number, s: number): SetRef {
  const week = meso.weeks[w]!
  const day = week.days[d]!
  const ex = day.exercises[e]!
  return { weekId: week.id, dayId: day.id, exerciseId: ex.id, setId: ex.sets[s]!.id }
}

const benchSet = (m: Meso, w: number, s: number) => m.weeks[w]!.days[0]!.exercises[0]!.sets[s]!

describe('logging sets', () => {
  it('records weight, reps and RIR and marks the set done', () => {
    const meso = createMeso(plan)
    const after = logSet(meso, ref(meso, 0, 0, 0, 0), { weight: 75, reps: 11, rir: 2 })
    expect(benchSet(after, 0, 0)).toMatchObject({ weight: 75, reps: 11, rir: 2, status: 'done' })
    expect(benchSet(meso, 0, 0).status).toBe('pending') // original untouched
  })

  it('logs a set as done with unknown reps, keeping the weight', () => {
    const meso = createMeso(plan)
    const after = logSet(meso, ref(meso, 0, 0, 0, 0), { weight: 80, reps: null, rir: null })
    expect(benchSet(after, 0, 0)).toMatchObject({ weight: 80, reps: null, status: 'done' })
    expect(exerciseProgress(after.weeks[0]!.days[0]!.exercises[0]!)).not.toBe('pending')
    // switching between counted and uncounted
    const counted = logSet(after, ref(after, 0, 0, 0, 0), { weight: 80, reps: 9, rir: null })
    expect(benchSet(counted, 0, 0).reps).toBe(9)
    expect(benchSet(logSet(counted, ref(counted, 0, 0, 0, 0), { weight: 80, reps: null, rir: null }), 0, 0).reps).toBeNull()
  })

  it('previous week with unknown reps still carries the weight forward', () => {
    let meso = createMeso(plan)
    meso = logSet(meso, ref(meso, 0, 0, 0, 0), { weight: 80, reps: null, rir: null })
    const r = ref(meso, 1, 0, 0, 0)
    expect(previousPerformance(meso, r)).toMatchObject({ weight: 80, reps: null })
    expect(suggestedEntry(meso, r).weight).toBe(80)
    expect(performed({ weight: 80, reps: null, rir: null }, 'lb')).toBe('80 lb × –')
  })

  it('round-trips a done set with unknown reps through a backup', () => {
    const base = createMeso(plan)
    const meso = logSet(base, ref(base, 0, 0, 0, 0), { weight: 80, reps: null, rir: null })
    expect(parseBackup(JSON.stringify(makeBackup([meso])))).toEqual({ ok: true, value: [meso] })
  })

  it('skips and resets a set', () => {
    const meso = createMeso(plan)
    const r = ref(meso, 0, 0, 0, 1)
    const skipped = skipSet(meso, r)
    expect(benchSet(skipped, 0, 1).status).toBe('skipped')
    expect(benchSet(resetSet(skipped, r), 0, 1)).toMatchObject({ status: 'pending', weight: null })
  })

  it('un-skips the exercise and day when you log into them', () => {
    let meso = createMeso(plan)
    const w = meso.weeks[0]!
    meso = setDaySkipped(meso, w.id, w.days[0]!.id, true)
    meso = setExerciseSkipped(meso, w.id, w.days[0]!.id, w.days[0]!.exercises[0]!.id, true)
    meso = logSet(meso, ref(meso, 0, 0, 0, 0), { weight: 75, reps: 10, rir: 1 })
    expect(meso.weeks[0]!.days[0]!.skipped).toBe(false)
    expect(meso.weeks[0]!.days[0]!.exercises[0]!.skipped).toBe(false)
  })

  it('saves day notes', () => {
    const meso = createMeso(plan)
    const w = meso.weeks[0]!
    expect(setDayNotes(meso, w.id, w.days[0]!.id, 'Shoulder tight').weeks[0]!.days[0]!.notes).toBe('Shoulder tight')
  })
})

describe('moving through a workout', () => {
  it('finds the next pending set, past skipped ones', () => {
    let meso = createMeso(plan)
    meso = skipSet(meso, ref(meso, 0, 0, 0, 0))
    expect(nextPendingSetIndex(meso.weeks[0]!.days[0]!.exercises[0]!)).toBe(1)
  })

  it('suggests the next unfinished exercise, wrapping round to ones you jumped past', () => {
    let meso = createMeso(plan)
    const day = () => meso.weeks[0]!.days[0]!
    expect(nextExercise(day(), day().exercises[0]!.id)?.name).toBe('DB Row')
    // Do DB Row first, then the suggestion after it should wrap back to the bench.
    meso = logSet(meso, ref(meso, 0, 0, 1, 0), { weight: 90, reps: 10, rir: 2 })
    meso = logSet(meso, ref(meso, 0, 0, 1, 1), { weight: 90, reps: 10, rir: 2 })
    expect(exerciseProgress(day().exercises[1]!)).toBe('done')
    expect(nextExercise(day(), day().exercises[1]!.id)?.name).toBe('Incline DB Bench')
  })

  it('suggests nothing once every exercise is done or skipped', () => {
    let meso = createMeso(plan)
    const w = meso.weeks[0]!
    for (const ex of w.days[0]!.exercises) meso = setExerciseSkipped(meso, w.id, w.days[0]!.id, ex.id, true)
    expect(nextExercise(meso.weeks[0]!.days[0]!)).toBeNull()
  })
})

describe('suggested numbers', () => {
  it('uses the plan weight before anything is logged', () => {
    const meso = createMeso(plan)
    expect(suggestedEntry(meso, ref(meso, 0, 0, 0, 0))).toEqual({ weight: 75, reps: null, rir: null })
  })

  it('carries the weight from the set you just did', () => {
    let meso = createMeso(plan)
    meso = logSet(meso, ref(meso, 0, 0, 0, 0), { weight: 80, reps: 9, rir: 1 })
    expect(suggestedEntry(meso, ref(meso, 0, 0, 0, 1)).weight).toBe(80)
  })

  it("uses last week's weight for the same set", () => {
    let meso = createMeso(plan)
    meso = logSet(meso, ref(meso, 0, 0, 0, 2), { weight: 70, reps: 12, rir: 2 })
    expect(previousPerformance(meso, ref(meso, 1, 0, 0, 2))).toMatchObject({ weight: 70, reps: 12, rir: 2, weekIndex: 0, dayName: 'Upper 1', sameRange: true })
    expect(suggestedEntry(meso, ref(meso, 1, 0, 0, 2)).weight).toBe(70)
  })

  it('shows a logged set as it was logged', () => {
    let meso = createMeso(plan)
    meso = logSet(meso, ref(meso, 0, 0, 0, 0), { weight: 77.5, reps: 8, rir: 0 })
    expect(suggestedEntry(meso, ref(meso, 0, 0, 0, 0))).toEqual({ weight: 77.5, reps: 8, rir: 0 })
  })
})

describe('previous performance across mesos', () => {
  it('falls back to the last logged week of the same lift in an earlier meso', () => {
    const old = createMeso({ ...plan, name: 'Old' }, new Date('2026-01-01'))
    const logged = logSet(old, ref(old, 1, 0, 0, 0), { weight: 80, reps: 10, rir: 2 })
    const fresh = createMeso({ ...plan, name: 'New' }, new Date('2026-02-01'))
    const prev = previousPerformance(fresh, ref(fresh, 0, 0, 0, 0), [logged, fresh])
    expect(prev).toMatchObject({ weight: 80, reps: 10, weekIndex: 1 })
    expect(prev?.source?.name).toBe('Old')
    expect(suggestedEntry(fresh, ref(fresh, 0, 0, 0, 0), [logged, fresh]).weight).toBe(80)
    expect(previousPerformance(fresh, ref(fresh, 0, 0, 0, 0))).toBeNull()
  })
})

describe('previous performance for a lift done in two rep ranges', () => {
  // Leg press twice a week: heavy 8-12 on Lower 1, light 15-20 on Lower 2.
  const twoRanges: MesoPlan = {
    name: 'Mass',
    units: 'lb',
    trainingWeeks: 4,
    days: [
      { name: 'Lower 1', exercises: [{ name: 'Leg Press', sets: [1, 2].map(() => ({ targetReps: '8-12', targetRir: '1-2', targetWeight: null })) }] },
      { name: 'Lower 2', exercises: [{ name: 'Leg Press', sets: [1, 2].map(() => ({ targetReps: '15-20', targetRir: '1-2', targetWeight: null })) }] },
    ],
  }
  const heavy = { weight: 405, reps: 12, rir: 2 }
  const light = { weight: 360, reps: 20, rir: 2 }

  function loggedOldMeso() {
    let old = createMeso({ ...twoRanges, name: 'Mass 3' }, new Date('2026-10-01'))
    for (const w of [0, 3]) {
      old = logSet(old, ref(old, w, 0, 0, 0), heavy)
      old = logSet(old, ref(old, w, 1, 0, 0), light)
    }
    return old
  }

  it("shows last meso's same-range day, not the other day's", () => {
    const old = loggedOldMeso()
    const fresh = createMeso({ ...twoRanges, name: 'Mass 4' }, new Date('2026-11-01'))
    const all = [old, fresh]
    expect(previousPerformance(fresh, ref(fresh, 0, 1, 0, 0), all)).toMatchObject({ ...light, weekIndex: 3, dayName: 'Lower 2', sameRange: true })
    expect(previousPerformance(fresh, ref(fresh, 0, 0, 0, 0), all)).toMatchObject({ ...heavy, weekIndex: 3, dayName: 'Lower 1', sameRange: true })
    expect(suggestedEntry(fresh, ref(fresh, 0, 1, 0, 0), all).weight).toBe(360)
  })

  it('within a meso, uses the same rep range even when the same day had nothing logged', () => {
    let meso = createMeso(twoRanges)
    meso = logSet(meso, ref(meso, 0, 0, 0, 0), heavy)
    meso = logSet(meso, ref(meso, 1, 1, 0, 0), light)
    // Week 3 Lower 2: last week's Lower 2 is in range.
    expect(previousPerformance(meso, ref(meso, 2, 1, 0, 0))).toMatchObject({ weight: 360, weekIndex: 1 })
    // Week 3 Lower 1: week 2 Lower 1 wasn't logged, so skip week 2's light day and go back to week 1.
    expect(previousPerformance(meso, ref(meso, 2, 0, 0, 0))).toMatchObject({ weight: 405, weekIndex: 0, dayName: 'Lower 1' })
  })

  it('falls back to another range, flagged, when this range was never done', () => {
    let meso = createMeso(twoRanges)
    meso = logSet(meso, ref(meso, 0, 0, 0, 0), heavy)
    expect(previousPerformance(meso, ref(meso, 1, 1, 0, 0))).toMatchObject({ weight: 405, targetReps: '8-12', sameRange: false })
  })

  it('treats en dashes and spaces in a rep range as the same range', () => {
    const old = loggedOldMeso()
    const fresh = createMeso(
      { ...twoRanges, days: twoRanges.days.map((d) => ({ ...d, exercises: d.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, targetReps: s.targetReps.replace('-', ' – ') })) })) })) },
      new Date('2026-11-01'),
    )
    expect(previousPerformance(fresh, ref(fresh, 0, 1, 0, 0), [old, fresh])).toMatchObject({ weight: 360, sameRange: true })
  })

  it('lists every earlier logged session newest first, across mesos', () => {
    const old = loggedOldMeso()
    let fresh = createMeso({ ...twoRanges, name: 'Mass 4' }, new Date('2026-11-01'))
    fresh = logSet(fresh, ref(fresh, 0, 0, 0, 0), heavy)
    fresh = logSet(fresh, ref(fresh, 0, 1, 0, 0), light)
    const history = liftHistory(fresh, ref(fresh, 0, 1, 0, 1), [old, fresh])
    // The current session (week 1 Lower 2) isn't history; earlier days this week are.
    expect(history.map((s) => `${s.meso.name} ${s.weekIndex} ${s.dayName}`)).toEqual(['Mass 4 0 Lower 1', 'Mass 3 3 Lower 2', 'Mass 3 3 Lower 1', 'Mass 3 0 Lower 2', 'Mass 3 0 Lower 1'])
    expect(history[0]!.thisMeso).toBe(true)
    expect(history[1]!.thisMeso).toBe(false)
  })
})
