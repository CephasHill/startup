import React from 'react';

export function About() {
  const [verse, setVerse] = React.useState(null);
  const [verseError, setVerseError] = React.useState('');

  React.useEffect(() => {
    fetch('/api/verse/random')
      .then((response) => {
        if (!response.ok) {
          throw new Error('Unable to load verse');
        }
        return response.json();
      })
      .then(setVerse)
      .catch(() => setVerseError('The daily verse is unavailable right now.'));
  }, []);

  return (
    <main className="container page-shell">
      <div className="card content-panel accent-top p-4 p-md-5">
        <p>
          Building a daily Bible reading habit is hard to do entirely alone. NT Connect offers a 5x5 weekday plan and a date-based 90-day sprint that divides all 260 New Testament chapters into daily readings. Users can log in, track their streaks, connect with friends, exchange messages, and share verses that stand out to them. Live friend activity helps make reading a supportive, community-driven study habit.
        </p>

        <div className="quote verse bg-light p-3">
          <h2 className="h5">Random New Testament verse</h2>
          {verse && (
            <>
              <div>{verse.text}</div>
              <div className="mt-2">- {verse.reference} ({verse.translation})</div>
            </>
          )}
          {!verse && !verseError && <div>Loading a verse...</div>}
          {verseError && <div className="text-danger">{verseError}</div>}
        </div>
      </div>
    </main>
  );
}