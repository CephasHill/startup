import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChapterReader } from '../components/ChapterReader';
import {
  BIBLE_VERSIONS,
  loadGospel,
} from '../data/bible';
import { getAssignedReadings } from '../data/readingPlan';
import { useSettings } from '../context/SettingsContext';
import { useProgress } from '../context/ProgressContext';

export function Read({ userEmail }) {
  const { book, chapter } = useParams();
  const navigate = useNavigate();
  const { bibleVersion, setBibleVersion, plan, planStartDate } = useSettings();
  const assignedReadings = getAssignedReadings(
    new Date(),
    plan,
    planStartDate
  );
  const currentReading = assignedReadings.find(
    (reading) => reading.book === book && reading.chapter === Number(chapter)
  ) || assignedReadings[0] || null;
  const currentIndex = currentReading
    ? assignedReadings.findIndex((reading) => reading.id === currentReading.id)
    : -1;
  const previousReading = assignedReadings[currentIndex - 1];
  const nextReading = assignedReadings[currentIndex + 1];
  const currentBook = currentReading ? currentReading.book : null;
  const currentChapter = currentReading ? currentReading.chapter : null;
  const [chapters, setChapters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { completedReadings, setCompletedReadings } = useProgress();

  useEffect(() => {
    if (!currentBook) return;
    if (!book || Number(chapter) !== currentChapter || book !== currentBook) {
      navigate(`/read/${currentBook}/${currentChapter}`, { replace: true });
    }
  }, [book, chapter, currentBook, currentChapter, navigate]);

  useEffect(() => {
    if (!currentBook) {
      setChapters([]);
      setError('');
      setLoading(false);
      return undefined;
    }

    const controller = new AbortController();

    async function loadChapter() {
      setLoading(true);
      setError('');

      try {
        const data = await loadGospel(currentBook, bibleVersion, controller.signal);
        setChapters(data);
      } catch (loadError) {
        if (loadError.name !== 'AbortError') {
          setError(loadError.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadChapter();

    return () => {
      controller.abort();
    };
  }, [bibleVersion, currentBook]);

  const chapterData = currentReading
    ? chapters.find((item) => item.chapter === currentReading.chapter)
    : null;
  const isCompleted = currentReading && completedReadings.includes(currentReading.id);

  const toggleCompleted = () => {
    setCompletedReadings((current) =>
      current.includes(currentReading.id)
        ? current.filter((id) => id !== currentReading.id)
        : [...current, currentReading.id]
    );
  };

  const changeBibleVersion = (event) => {
    setBibleVersion(event.target.value);
  };

  if (loading) {
    return <main className="container page-shell">Loading chapter...</main>;
  }

  if (error) {
    return <main className="container page-shell"><p className="alert alert-danger">{error}</p></main>;
  }

  if (!currentReading) {
    return (
      <main className="container page-shell">
        <p className="alert alert-info">
          No chapters are assigned today. Check your reading plan and start date on Home.
        </p>
        <Link className="btn btn-outline-primary" to="/">Return to Home</Link>
      </main>
    );
  }

  if (!chapterData) {
    return <main className="container page-shell"><p className="alert alert-warning">Chapter not found.</p></main>;
  }

  return (
    <main className="container page-shell reader-main">
      <div className="d-flex justify-content-between align-items-center gap-3 mb-3">
        {previousReading ? (
          <Link className="btn btn-outline-primary" to={`/read/${previousReading.book}/${previousReading.chapter}`}>
            &larr; Previous
          </Link>
        ) : <span />}
        <div className="d-flex flex-column align-items-center gap-1">
          <span className="text-secondary text-center">Reading {currentIndex + 1} of {assignedReadings.length}</span>
          <label className="translation-picker translation-picker-compact" htmlFor="read-bible-version">
            <span>Version</span>
            <select
              id="read-bible-version"
              value={bibleVersion}
              onChange={changeBibleVersion}
            >
              {BIBLE_VERSIONS.map((version) => (
                <option key={version.value} value={version.value}>{version.label}</option>
              ))}
            </select>
          </label>
        </div>
        {nextReading ? (
          <Link className="btn btn-outline-primary" to={`/read/${nextReading.book}/${nextReading.chapter}`}>
            Next &rarr;
          </Link>
        ) : <span />}
      </div>

      <ChapterReader
        chapter={chapterData}
        userEmail={userEmail}
        bibleVersion={bibleVersion}
      />

      <div className="card p-3 mt-3">
        <label className="d-flex align-items-center gap-3 mb-0">
          <input
            className="form-check-input"
            type="checkbox"
            checked={isCompleted}
            onChange={toggleCompleted}
          />
          <span>
            <strong>Mark {currentReading.label} as complete</strong>
            <span className="d-block text-secondary small">Your progress and streak are saved to your account.</span>
          </span>
        </label>
      </div>
    </main>
  );
}
