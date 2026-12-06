// The screen you use mid-workout: one exercise, one set at a time.
// Log a set (or skip it) and it moves you to the next one. When the exercise
// is finished it offers the next one in your usual order — or pick any.

import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  hasRepRange,
  liftHistory,
  logSet,
  nextExercise,
  nextPendingSetIndex,
  previousPerformance,
  resetSet,
  setExerciseSkipped,
  skipSet,
  suggestedEntry,
  type LiftSession,
  type PreviousSet,
  type SetRef,
} from '../domain/logging'
import { INTENSITY_LEVELS, intensityOf } from '../domain/intensity'
import { exerciseProgress, weekLabel } from '../domain/meso'
import type { Day, DayExercise, Meso, Units, Week } from '../domain/types'
import { Badge, NotFound, NumberInput, Screen } from '../ui/components'
import { exerciseTarget, num, performed, performedShort, setTarget } from '../ui/format'
import { paths, useRouteData } from '../ui/useRouteData'

export function ExerciseScreen() {
  const { meso, week, weekIndex, day, exercise } = useRouteData()
  if (!meso || !week || !day || !exercise) return <NotFound what="exercise" />
  // key: switching exercise starts the screen afresh rather than reusing the last one's state.
  return <ExerciseLogger key={exercise.id} meso={meso} week={week} weekIndex={weekIndex} day={day} exercise={exercise} />
}

function ExerciseLogger({ meso, week, weekIndex, day, exercise }: { meso: Meso; week: Week; weekIndex: number; day: Day; exercise: DayExercise }) {
  const { store } = useRouteData()
  const navigate = useNavigate()
  const firstPending = nextPendingSetIndex(exercise)
  const [selectedId, setSelectedId] = useState(exercise.sets[firstPending === -1 ? 0 : firstPending]!.id)
  const [justFinished, setJustFinished] = useState(false)

  const selectedIndex = Math.max(0, exercise.sets.findIndex((s) => s.id === selectedId))
  const selected = exercise.sets[selectedIndex]!
  const ref: SetRef = { weekId: week.id, dayId: day.id, exerciseId: exercise.id, setId: selected.id }
  const progress = exerciseProgress(exercise)
  const after = nextExercise(day, exercise.id)

  /** Apply a change, then jump to the next set still to do — or show "exercise done". */
  function applyAndAdvance(change: (m: Meso) => Meso) {
    const updated = store.update(meso.id, change)
    const ex = updated?.weeks.find((w) => w.id === week.id)?.days.find((d) => d.id === day.id)?.exercises.find((e) => e.id === exercise.id)
    if (!ex) return
    const i = nextPendingSetIndex(ex)
    if (i === -1) setJustFinished(true)
    else setSelectedId(ex.sets[i]!.id)
  }

  const goTo = (ex: DayExercise) => navigate(paths.exercise(meso.id, week.id, day.id, ex.id), { replace: true })

  return (
    <Screen title={exercise.name} subtitle={`${weekLabel(meso, weekIndex)} · ${day.name}`} back={paths.day(meso.id, week.id, day.id)}>
      <ExerciseSwitcher day={day} currentId={exercise.id} onPick={goTo} />

      {exercise.skipped && (
        <div className="banner banner-info">
          <span>Skipped. Logging a set brings it back.</span>
        </div>
      )}

      {(justFinished || progress === 'done') && (
        <section className="card hero done-panel">
          <h2>{exercise.name} done</h2>
          {after ? (
            <button className="btn btn-primary btn-block btn-large" onClick={() => goTo(after)}>
              Next: {after.name}
            </button>
          ) : (
            <Link className="btn btn-primary btn-block btn-large" to={paths.day(meso.id, week.id, day.id)}>
              All exercises done — back to day
            </Link>
          )}
        </section>
      )}

      <div className="set-strip" role="tablist" aria-label="Sets">
        {exercise.sets.map((s, i) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={s.id === selected.id}
            className={`set-chip set-chip-${s.status}${s.id === selected.id ? ' active' : ''}`}
            onClick={() => {
              setSelectedId(s.id)
              setJustFinished(false)
            }}
          >
            <span className="set-chip-num">Set {i + 1}</span>
            <span className="set-chip-detail">{s.status === 'done' ? `${num(s.weight)}×${num(s.reps)}` : s.status === 'skipped' ? 'skipped' : s.targetReps}</span>
          </button>
        ))}
      </div>

      {/* key: picking a different set resets the boxes to that set's numbers. */}
      <SetForm
        key={selected.id}
        meso={meso}
        setRef={ref}
        index={selectedIndex}
        total={exercise.sets.length}
        units={meso.units}
        onLog={(entry) => applyAndAdvance((m) => logSet(m, ref, entry))}
        onSkip={() => applyAndAdvance((m) => skipSet(m, ref))}
        onReset={() => {
          store.update(meso.id, (m) => resetSet(m, ref))
          setJustFinished(false)
        }}
      />

      <button className="btn btn-ghost btn-block" onClick={() => store.update(meso.id, (m) => setExerciseSkipped(m, week.id, day.id, exercise.id, !exercise.skipped))}>
        {exercise.skipped ? 'Unskip exercise' : 'Skip this exercise'}
      </button>
    </Screen>
  )
}

/** Every exercise in the day as a row of chips, so you can jump to any of them. */
function ExerciseSwitcher({ day, currentId, onPick }: { day: Day; currentId: string; onPick: (ex: DayExercise) => void }) {
  const active = useRef<HTMLButtonElement>(null)
  // Exercises further down the day sit off-screen to the right; bring the current one into view.
  // Braces matter: newer browsers return a Promise from scrollIntoView, and React would call it as a cleanup.
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [currentId])
  return (
    <nav className="switcher" aria-label="Exercises in this day">
      {day.exercises.map((ex) => (
        <button
          key={ex.id}
          ref={ex.id === currentId ? active : undefined}
          className={`switcher-chip switcher-${exerciseProgress(ex)}${ex.id === currentId ? ' active' : ''}`}
          aria-current={ex.id === currentId}
          onClick={() => onPick(ex)}
        >
          {ex.name}
        </button>
      ))}
    </nav>
  )
}

function SetForm(props: {
  meso: Meso
  setRef: SetRef
  index: number
  total: number
  units: Units
  onLog: (entry: { weight: number | null; reps: number | null; rir: number | null }) => void
  onSkip: () => void
  onReset: () => void
}) {
  const { store } = useRouteData()
  const set = props.meso.weeks.find((w) => w.id === props.setRef.weekId)!.days.find((d) => d.id === props.setRef.dayId)!.exercises.find((e) => e.id === props.setRef.exerciseId)!.sets[props.index]!
  const [initial] = useState(() => suggestedEntry(props.meso, props.setRef, store.mesos))
  const [previous] = useState(() => previousPerformance(props.meso, props.setRef, store.mesos))
  const [history] = useState(() => liftHistory(props.meso, props.setRef, store.mesos))
  const [showHistory, setShowHistory] = useState(false)
  const [weight, setWeight] = useState(initial.weight)
  const [reps, setReps] = useState(initial.reps)
  const [rir, setRir] = useState(initial.rir)
  const intensity = intensityOf(rir)
  const step = props.units === 'lb' ? 5 : 2.5
  const bump = (value: number | null, by: number, min = 0) => Math.max(min, Number(((value ?? 0) + by).toFixed(2)))

  return (
    <section className="card set-form">
      <div className="set-form-head">
        <h2>
          Set {props.index + 1} <span className="muted">of {props.total}</span>
        </h2>
        {set.status === 'done' && <Badge tone="success">Logged</Badge>}
        {set.status === 'skipped' && <Badge tone="muted">Skipped</Badge>}
      </div>
      <p className="target">Target: {setTarget(set, props.units)}</p>
      {previous && (
        <button className="prev-toggle" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
          <span>
            {previousLabel(previous, props.meso)}: {performed(previous, props.units)}
          </span>
          <span className={`chevron${showHistory ? ' open' : ''}`} aria-hidden>
            ›
          </span>
        </button>
      )}
      {showHistory && <LiftHistory sessions={history} targetReps={set.targetReps} previous={previous} units={props.units} />}

      <div className="big-field">
        <span>Weight ({props.units})</span>
        <div className="big-input">
          <button aria-label={`Weight minus ${step}`} onClick={() => setWeight(bump(weight, -step))}>
            −
          </button>
          <NumberInput aria-label="Weight" value={weight} placeholder="BW" onValue={setWeight} />
          <button aria-label={`Weight plus ${step}`} onClick={() => setWeight(bump(weight, step))}>
            +
          </button>
        </div>
      </div>

      <div className="big-field">
        <span>Reps</span>
        <div className="big-input">
          <button aria-label="One fewer rep" onClick={() => setReps(bump(reps, -1))}>
            −
          </button>
          <NumberInput aria-label="Reps" inputMode="numeric" value={reps} placeholder={set.targetReps} onValue={setReps} />
          <button aria-label="One more rep" onClick={() => setReps(bump(reps, 1))}>
            +
          </button>
        </div>
        <button className="btn btn-block" onClick={() => props.onLog({ weight, reps: null, rir })}>
          Didn't count reps
        </button>
      </div>

      <div className="big-field">
        <span>Intensity</span>
        <div className="rir-chips" role="radiogroup" aria-label="Intensity">
          {INTENSITY_LEVELS.map((l) => (
            <button
              key={l.level}
              role="radio"
              aria-label={l.label}
              title={l.label}
              aria-checked={intensity === l.level}
              className={intensity === l.level ? 'active' : ''}
              onClick={() => setRir(intensity === l.level ? null : l.rir)}
            >
              {l.emoji}
            </button>
          ))}
        </div>
      </div>

      <div className="footer-split">
        {set.status === 'pending' ? (
          <button className="btn" onClick={props.onSkip}>
            Skip set
          </button>
        ) : (
          <button className="btn" onClick={props.onReset}>
            {set.status === 'skipped' ? 'Unskip' : 'Undo'}
          </button>
        )}
        <button className="btn btn-primary btn-large" disabled={reps === null} onClick={() => props.onLog({ weight, reps, rir })}>
          {set.status === 'done' ? 'Update set' : 'Log set'}
        </button>
      </div>
    </section>
  )
}

/** "Mass 3 · Week 4 · Lower 2", plus the rep range when it isn't the one you're doing now. */
function previousLabel(previous: PreviousSet, meso: Meso): string {
  const where = sessionLabel(previous.source ?? meso, previous.weekIndex, previous.dayName, !previous.source)
  return previous.sameRange ? where : `${where} (${previous.targetReps})`
}

function sessionLabel(meso: Meso, weekIndex: number, dayName: string, thisMeso: boolean): string {
  return [thisMeso ? '' : meso.name, weekLabel(meso, weekIndex), dayName].filter(Boolean).join(' · ')
}

const HISTORY_PAGE = 6

/** Earlier sessions of this lift, newest first. Starts on this set's rep range; "All" shows the rest. */
function LiftHistory({ sessions, targetReps, previous, units }: { sessions: LiftSession[]; targetReps: string; previous: PreviousSet | null; units: Units }) {
  const inRange = sessions.filter((s) => hasRepRange(s, targetReps))
  const [all, setAll] = useState(inRange.length === 0)
  const [shown, setShown] = useState(HISTORY_PAGE)
  const list = all ? sessions : inRange
  const isPrevious = (s: LiftSession) =>
    previous !== null && s.weekIndex === previous.weekIndex && s.dayName === previous.dayName && (previous.source ? s.meso.id === previous.source.id : s.thisMeso)

  return (
    <div className="lift-history">
      {inRange.length > 0 && inRange.length < sessions.length && (
        <div className="history-filter" role="radiogroup" aria-label="Which sessions">
          <button role="radio" aria-checked={!all} className={all ? '' : 'active'} onClick={() => setAll(false)}>
            {targetReps} reps
          </button>
          <button role="radio" aria-checked={all} className={all ? 'active' : ''} onClick={() => setAll(true)}>
            All
          </button>
        </div>
      )}
      <ol className="history-list">
        {list.slice(0, shown).map((s) => (
          <li key={`${s.meso.id}-${s.exercise.id}`} className={isPrevious(s) ? 'current' : ''}>
            <div className="history-head">
              <span>{sessionLabel(s.meso, s.weekIndex, s.dayName, s.thisMeso)}</span>
              <span className="muted small">{exerciseTarget(s.exercise.sets, units)}</span>
            </div>
            <div className="history-sets">
              {s.exercise.sets.map((set) => (
                <span key={set.id} className={set.status === 'done' ? '' : 'muted'}>
                  {set.status === 'done' ? performedShort(set) : set.status === 'skipped' ? 'skipped' : '—'}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ol>
      {list.length > shown && (
        <button className="btn btn-ghost btn-block" onClick={() => setShown(shown + HISTORY_PAGE)}>
          Show older ({list.length - shown})
        </button>
      )}
    </div>
  )
}
