// Recording a workout: logging sets, skipping things, and suggesting numbers.

import { exerciseKey, exerciseProgress, findWeekIndex, isFinished } from './meso'
import type { Day, DayExercise, Meso, WorkoutSet } from './types'

/** Where a set lives. Ids, not positions, so reordering exercises never mixes up results. */
export interface SetRef {
  weekId: string
  dayId: string
  exerciseId: string
  setId: string
}

export interface SetEntry {
  weight: number | null
  reps: number | null
  rir: number | null
}

/**
 * Copy the meso, let `change` edit the copy, stamp the time, and return it.
 * The original is untouched — React relies on that to know something changed.
 */
export function withChange(meso: Meso, change: (draft: Meso) => void, now: Date = new Date()): Meso {
  const draft = structuredClone(meso)
  change(draft)
  draft.updatedAt = now.toISOString()
  return draft
}

function dayIn(draft: Meso, weekId: string, dayId: string): Day {
  const day = draft.weeks.find((w) => w.id === weekId)?.days.find((d) => d.id === dayId)
  if (!day) throw new Error('Day not found.')
  return day
}

function exerciseIn(draft: Meso, weekId: string, dayId: string, exerciseId: string): DayExercise {
  const ex = dayIn(draft, weekId, dayId).exercises.find((e) => e.id === exerciseId)
  if (!ex) throw new Error('Exercise not found.')
  return ex
}

function setIn(draft: Meso, ref: SetRef): WorkoutSet {
  const set = exerciseIn(draft, ref.weekId, ref.dayId, ref.exerciseId).sets.find((s) => s.id === ref.setId)
  if (!set) throw new Error('Set not found.')
  return set
}

// ── Sets ─────────────────────────────────────────────────────────────────

export function logSet(meso: Meso, ref: SetRef, entry: SetEntry, now?: Date): Meso {
  return withChange(
    meso,
    (draft) => {
      const set = setIn(draft, ref)
      set.weight = entry.weight
      set.reps = entry.reps
      set.rir = entry.rir
      set.status = 'done'
      // Logging a set means you're doing this exercise after all.
      exerciseIn(draft, ref.weekId, ref.dayId, ref.exerciseId).skipped = false
      dayIn(draft, ref.weekId, ref.dayId).skipped = false
    },
    now,
  )
}

export function skipSet(meso: Meso, ref: SetRef, now?: Date): Meso {
  return withChange(
    meso,
    (draft) => {
      const set = setIn(draft, ref)
      set.status = 'skipped'
      set.weight = null
      set.reps = null
      set.rir = null
    },
    now,
  )
}

/** Undo a logged or skipped set: back to pending, results cleared. */
export function resetSet(meso: Meso, ref: SetRef, now?: Date): Meso {
  return withChange(
    meso,
    (draft) => {
      const set = setIn(draft, ref)
      set.status = 'pending'
      set.weight = null
      set.reps = null
      set.rir = null
    },
    now,
  )
}

// ── Exercises and days ───────────────────────────────────────────────────

export function setExerciseSkipped(meso: Meso, weekId: string, dayId: string, exerciseId: string, skipped: boolean, now?: Date): Meso {
  return withChange(meso, (draft) => void (exerciseIn(draft, weekId, dayId, exerciseId).skipped = skipped), now)
}

export function setDaySkipped(meso: Meso, weekId: string, dayId: string, skipped: boolean, now?: Date): Meso {
  return withChange(meso, (draft) => void (dayIn(draft, weekId, dayId).skipped = skipped), now)
}

export function setDayNotes(meso: Meso, weekId: string, dayId: string, notes: string, now?: Date): Meso {
  return withChange(meso, (draft) => void (dayIn(draft, weekId, dayId).notes = notes), now)
}

// ── Navigation ───────────────────────────────────────────────────────────

/** Index of the first set still to do, or -1 when every set is logged or skipped. */
export function nextPendingSetIndex(ex: DayExercise): number {
  return ex.sets.findIndex((s) => s.status === 'pending')
}

/**
 * The exercise to suggest after `currentId`: the next unfinished one in the
 * day's order, wrapping round to any you jumped past. Null when the day's done.
 */
export function nextExercise(day: Day, currentId?: string): DayExercise | null {
  const start = currentId ? day.exercises.findIndex((e) => e.id === currentId) + 1 : 0
  const ordered = [...day.exercises.slice(start), ...day.exercises.slice(0, start)]
  return ordered.find((e) => e.id !== currentId && !isFinished(exerciseProgress(e))) ?? null
}

// ── Suggestions ──────────────────────────────────────────────────────────

/** "15 – 20 " and "15-20" are the same rep range. */
export function repRangeKey(targetReps: string): string {
  return targetReps.replace(/[–—]/g, '-').replace(/\s+/g, '').toLowerCase()
}

/** One past time you did a lift: one exercise on one day, with at least one logged set. */
export interface LiftSession {
  meso: Meso
  weekIndex: number
  dayName: string
  exercise: DayExercise
  /** True when it's from the meso you're logging in now. */
  thisMeso: boolean
}

/** Does this session have a set planned in this rep range? */
export function hasRepRange(session: LiftSession, targetReps: string): boolean {
  const key = repRangeKey(targetReps)
  return session.exercise.sets.some((s) => repRangeKey(s.targetReps) === key)
}

/**
 * Every earlier time you logged this lift (same exercise name), newest first:
 * earlier days in this meso, then earlier mesos. The set you're on now isn't included.
 */
export function liftHistory(meso: Meso, ref: SetRef, allMesos: Meso[] = []): LiftSession[] {
  const weekIndex = findWeekIndex(meso, ref.weekId)
  const dayIndex = meso.weeks[weekIndex]?.days.findIndex((d) => d.id === ref.dayId) ?? -1
  const ex = meso.weeks[weekIndex]?.days[dayIndex]?.exercises.find((e) => e.id === ref.exerciseId)
  if (!ex) return []
  const key = exerciseKey(ex.name)
  const sessions: LiftSession[] = []

  const collect = (m: Meso, before: { week: number; day: number } | null) => {
    for (let w = m.weeks.length - 1; w >= 0; w--) {
      const days = m.weeks[w]!.days
      for (let d = days.length - 1; d >= 0; d--) {
        if (before && (w > before.week || (w === before.week && d >= before.day))) continue
        const day = days[d]!
        for (const match of day.exercises) {
          if (exerciseKey(match.name) !== key || !match.sets.some((s) => s.status === 'done')) continue
          sessions.push({ meso: m, weekIndex: w, dayName: day.name, exercise: match, thisMeso: m.id === meso.id })
        }
      }
    }
  }

  collect(meso, { week: weekIndex, day: dayIndex })
  const earlier = allMesos.filter((m) => m.id !== meso.id && m.createdAt < meso.createdAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  for (const other of earlier) collect(other, null)
  return sessions
}

export interface PreviousSet {
  weight: number | null
  reps: number | null
  rir: number | null
  /** Index of the week it came from; pass it to weekLabel() to show "Week 2". */
  weekIndex: number
  dayName: string
  /** The rep range that set was planned for. */
  targetReps: string
  /** False when nothing in your history matched this set's rep range, so this is a different one. */
  sameRange: boolean
  /** Set when it came from an earlier meso rather than this one. */
  source?: Meso
}

/**
 * What you did last time for this set: the most recent earlier week where this lift
 * was logged in the same rep range, preferring the same day (so a lift you do
 * heavy on one day and light on another compares like with like). Within that
 * session, the same set number if it was logged, else its last logged set in range.
 * If you've never done this rep range, falls back to the most recent of any range.
 */
export function previousPerformance(meso: Meso, ref: SetRef, allMesos: Meso[] = []): PreviousSet | null {
  const weekIndex = findWeekIndex(meso, ref.weekId)
  const day = meso.weeks[weekIndex]?.days.find((d) => d.id === ref.dayId)
  const ex = day?.exercises.find((e) => e.id === ref.exerciseId)
  const setIndex = ex?.sets.findIndex((s) => s.id === ref.setId) ?? -1
  if (!day || !ex || setIndex === -1) return null
  const range = repRangeKey(ex.sets[setIndex]!.targetReps)
  const dayKey = exerciseKey(day.name)

  // Earlier weeks only (not earlier days this week), and within each week the same day first.
  const sessions = liftHistory(meso, ref, allMesos).filter((s) => !s.thisMeso || s.weekIndex < weekIndex)
  const ordered = sessions
    .map((s, i) => ({ s, i }))
    .sort((a, b) => {
      if (a.s.meso.id !== b.s.meso.id || a.s.weekIndex !== b.s.weekIndex) return a.i - b.i
      const aSame = exerciseKey(a.s.dayName) === dayKey ? 0 : 1
      const bSame = exerciseKey(b.s.dayName) === dayKey ? 0 : 1
      return aSame - bSame || a.i - b.i
    })
    .map(({ s }) => s)

  const pick = (session: LiftSession, inRange: boolean): WorkoutSet | undefined => {
    const ok = (s: WorkoutSet | undefined) => s?.status === 'done' && (!inRange || repRangeKey(s.targetReps) === range)
    const same = session.exercise.sets[setIndex]
    return ok(same) ? same : session.exercise.sets.filter(ok).at(-1)
  }

  for (const inRange of [true, false]) {
    for (const session of ordered) {
      const set = pick(session, inRange)
      if (!set) continue
      return {
        weight: set.weight,
        reps: set.reps,
        rir: set.rir,
        weekIndex: session.weekIndex,
        dayName: session.dayName,
        targetReps: set.targetReps,
        sameRange: inRange,
        ...(session.thisMeso ? {} : { source: session.meso }),
      }
    }
  }
  return null
}

/**
 * What to pre-fill in the logger. A logged set shows its own numbers. Otherwise
 * weight comes from the set you just did, else last week, else the plan; reps
 * and RIR are left for you to type, because those are the honest part.
 */
export function suggestedEntry(meso: Meso, ref: SetRef, allMesos: Meso[] = []): SetEntry {
  const ex = meso.weeks.find((w) => w.id === ref.weekId)?.days.find((d) => d.id === ref.dayId)?.exercises.find((e) => e.id === ref.exerciseId)
  const setIndex = ex?.sets.findIndex((s) => s.id === ref.setId) ?? -1
  const set = ex?.sets[setIndex]
  if (!ex || !set) return { weight: null, reps: null, rir: null }
  if (set.status === 'done') return { weight: set.weight, reps: set.reps, rir: set.rir }

  const earlierThisSession = ex.sets.slice(0, setIndex).filter((s) => s.status === 'done').at(-1)
  const weight = earlierThisSession?.weight ?? previousPerformance(meso, ref, allMesos)?.weight ?? set.targetWeight
  return { weight: weight ?? null, reps: null, rir: null }
}
