import React from 'react';
import { Link } from 'react-router-dom';
import {
  getAssignedReadings,
  getSprintDayNumber,
  PLAN_OPTIONS,
  SPRINT_PLAN,
} from '../data/readingPlan';
import { useSettings } from '../context/SettingsContext';
import { useProgress } from '../context/ProgressContext';

export function Home() {
  const { plan, setPlan, planStartDate, setPlanStartDate } = useSettings();
  const currentDate = new Date();
  const assignedReadings = getAssignedReadings(currentDate, plan, planStartDate);
  const sprintDayNumber = plan === SPRINT_PLAN
    ? getSprintDayNumber(currentDate, planStartDate)
    : null;
  const today = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(currentDate);
  const { completedReadings, setCompletedReadings, streak } = useProgress();
  const completedReadingCount = assignedReadings.filter((reading) => (
    completedReadings.includes(reading.id)
  )).length;
  const completionPercent = assignedReadings.length > 0
    ? Math.round((completedReadingCount / assignedReadings.length) * 100)
    : 0;
  const sprintStatus = sprintDayNumber === null
    ? 'Choose a valid start date.'
    : sprintDayNumber < 1
      ? `Starts in ${1 - sprintDayNumber} day${sprintDayNumber === 0 ? '' : 's'}.`
      : sprintDayNumber > 90
        ? 'The 90-day sprint is complete. Choose a new start date to begin again.'
        : `Day ${sprintDayNumber} of 90.`;

  const toggleReading = (readingId) => {
    setCompletedReadings((current) =>
      current.includes(readingId)
        ? current.filter((id) => id !== readingId)
        : [...current, readingId]
    );
  };

  return (
    <main className="container page-shell">
      <div className="card content-panel accent-top p-4 p-md-5">
        <div className="d-flex flex-wrap justify-content-between align-items-start gap-3">
          <div>
            <p className="text-uppercase text-secondary small fw-semibold mb-2">{today}</p>
            <h1 className="mb-2">Welcome back to NT Connect</h1>
            <p className="lead mb-0">Keep building your daily New Testament reading habit.</p>
          </div>
          <div className="streak-card text-center p-3 rounded">
            <span className="d-block display-6 fw-bold">{streak}</span>
            <span className="small">day streak</span>
          </div>
        </div>

        <section aria-labelledby="progress-heading">
          <h2 id="progress-heading" className="section-title mt-5">Your progress</h2>
          <div className="d-flex justify-content-between mb-2">
            <span>
              {assignedReadings.length > 0
                ? `${completedReadingCount} of ${assignedReadings.length} readings completed`
                : 'No reading assigned today'}
            </span>
            <strong>{completionPercent}%</strong>
          </div>
          <progress
            className="w-100"
            value={completedReadingCount}
            max={Math.max(assignedReadings.length, 1)}
            aria-label="Today's reading progress"
          />
        </section>

        <section aria-labelledby="plan-heading">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-5">
            <h2 id="plan-heading" className="section-title mb-0">Current plan</h2>
            <label className="visually-hidden" htmlFor="reading-plan">Current reading plan</label>
            <select
              className="form-select plan-select"
              id="reading-plan"
              value={plan}
              onChange={(event) => setPlan(event.target.value)}
            >
              {PLAN_OPTIONS.map((option) => (
                <option key={option.value} value={option.value} disabled={option.disabled}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <p className="mt-2 mb-0">Today's assigned reading is ready when you are.</p>
          {plan === SPRINT_PLAN && (
            <div className="mt-3">
              <label className="form-label" htmlFor="sprint-start-date">
                90-Day Sprint start date
              </label>
              <input
                className="form-control"
                id="sprint-start-date"
                type="date"
                value={planStartDate}
                onChange={(event) => setPlanStartDate(event.target.value)}
              />
              <p className="small text-secondary mt-2 mb-1">
                {sprintStatus} Three chapters are assigned on eight days, then two on every ninth day.
              </p>
              <p className="small text-secondary mb-0">
                The schedule reads all 260 New Testament chapters in order over 90 calendar days.
              </p>
            </div>
          )}
        </section>

        <section aria-labelledby="assigned-heading">
          <h2 id="assigned-heading" className="section-title mt-4">Today's assigned reading</h2>
          {assignedReadings.length === 0 ? (
            <p className="text-secondary">
              {plan === SPRINT_PLAN && sprintDayNumber > 90
                ? 'Your sprint is complete. Set a new start date to begin another one.'
                : `Your sprint begins on ${planStartDate}.`}
            </p>
          ) : (
            <div className="list-group">
              {assignedReadings.map((reading) => {
                const completed = completedReadings.includes(reading.id);

                return (
                  <div className="list-group-item d-flex align-items-center gap-3" key={reading.id}>
                    <input
                      className="form-check-input mt-0"
                      type="checkbox"
                      id={reading.id}
                      checked={completed}
                      onChange={() => toggleReading(reading.id)}
                    />
                    <div className="flex-grow-1">
                      <label className={`d-block fw-semibold ${completed ? 'text-decoration-line-through text-secondary' : ''}`} htmlFor={reading.id}>
                        {reading.label}
                      </label>
                      <span className="small text-secondary">{reading.detail}</span>
                    </div>
                    <Link className="btn btn-sm btn-outline-primary" to={`/read/${reading.book}/${reading.chapter}`}>Read</Link>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
