import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BIBLE_VERSIONS } from '../data/bible';

function renderText(text) {
  const parts = text.split(/(\^\[[^\]]+\]\^)/g);

  return parts.map((part, index) => {
    const footnote = part.match(/^\^\[([^\]]+)\]\^$/);

    if (footnote) {
      return <sup key={`${part}-${index}`}>{footnote[1]}</sup>;
    }

    return <React.Fragment key={`${part}-${index}`}>{part}</React.Fragment>;
  });
}

function getVerseText(verse) {
  return verse.lines
    .map((line) => line.text.replace(/\^\[([^\]]+)\]\^/g, '$1'))
    .join(' ');
}

export function ChapterReader({
  chapter,
  showHeading = true,
  userEmail,
  bibleVersion = 'bsb',
}) {
  const [selectedVerse, setSelectedVerse] = useState(null);
  const [friends, setFriends] = useState([]);
  const [selectedFriendEmail, setSelectedFriendEmail] = useState('');
  const [shareNote, setShareNote] = useState('');
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [shareError, setShareError] = useState('');
  const sharePanelRef = useRef(null);

  useEffect(() => {
    setSelectedVerse(null);
    setShareNote('');
    setShareError('');
  }, [bibleVersion, chapter.book, chapter.chapter]);

  useEffect(() => {
    if (!selectedVerse) return undefined;

    function dismissOnOutsideClick(event) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (sharePanelRef.current && sharePanelRef.current.contains(target)) return;
      if (target.closest('.chapter-verse')) return;
      setSelectedVerse(null);
      setShareNote('');
    }

    function dismissOnEscape(event) {
      if (event.key === 'Escape') {
        setSelectedVerse(null);
        setShareNote('');
      }
    }

    document.addEventListener('pointerdown', dismissOnOutsideClick);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOnOutsideClick);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [selectedVerse]);

  useEffect(() => {
    if (!userEmail) {
      setFriends([]);
      setSelectedFriendEmail('');
      return undefined;
    }

    let cancelled = false;
    setFriendsLoading(true);
    fetch('/api/friends')
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.msg || 'Unable to load friends');
        return result;
      })
      .then((loadedFriends) => {
        if (cancelled) return;
        setFriends(loadedFriends);
        setSelectedFriendEmail((currentEmail) => (
          loadedFriends.some((friend) => friend.email === currentEmail)
            ? currentEmail
            : loadedFriends[0]?.email || ''
        ));
        setShareError('');
      })
      .catch((error) => {
        if (!cancelled) setShareError(error.message);
      })
      .finally(() => {
        if (!cancelled) setFriendsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userEmail]);

  function selectVerse(verse) {
    setSelectedVerse({
      reference: `${chapter.book} ${chapter.chapter}:${verse.number}`,
      text: getVerseText(verse),
    });
    setShareNote('');
    setShareError('');
  }

  async function shareVerse(event) {
    event.preventDefault();
    setShareError('');
    const versionLabel = BIBLE_VERSIONS.find((version) => version.value === bibleVersion);

    try {
      const response = await fetch(
        `/api/friends/${encodeURIComponent(selectedFriendEmail)}/messages`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            kind: 'verse',
            verse: {
              ...selectedVerse,
              translation: versionLabel ? versionLabel.label : bibleVersion,
              note: shareNote.trim(),
            },
          }),
        }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.msg || 'Unable to share verse');
      setSelectedVerse(null);
      setShareNote('');
    } catch (error) {
      setShareError(error.message);
    }
  }

  return (
    <article className="container page-shell chapter-copy bg-white p-4 p-md-5">
      {showHeading && (
        <>
          <h1>{chapter.book}</h1>
          <h2 className="text-secondary">Chapter {chapter.chapter}</h2>
        </>
      )}

      {chapter.content.map((block) => {
        if (block.type === 'heading') {
          return <h3 key={`${chapter.book}-${chapter.chapter}-heading-${block.text}`}>{block.text}</h3>;
        }

        if (block.type === 'verse') {
          const isSelected = selectedVerse &&
            selectedVerse.reference === `${chapter.book} ${chapter.chapter}:${block.number}`;
          return (
            <React.Fragment key={`${chapter.book}-${chapter.chapter}-verse-${block.number}`}>
              <p
                className={`chapter-verse${isSelected ? ' selected' : ''}`}
                id={`${chapter.book}-${chapter.chapter}-${block.number}`}
                role="button"
                tabIndex={0}
                aria-label={`Select ${chapter.book} ${chapter.chapter}:${block.number} to share`}
                aria-pressed={Boolean(isSelected)}
                onClick={() => selectVerse(block)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    selectVerse(block);
                  }
                }}
              >
                <strong>{block.number}</strong>{' '}
                {block.lines.map((line, lineIndex) => (
                  <React.Fragment key={`${line.text}-${lineIndex}`}>
                    {lineIndex > 0 && <br />}
                    {renderText(line.text)}
                  </React.Fragment>
                ))}
              </p>
              {isSelected && (
                <section
                  ref={sharePanelRef}
                  className="verse-share-panel p-3 rounded"
                  aria-labelledby="share-verse-heading"
                  aria-live="polite"
                >
                  <h2 id="share-verse-heading" className="h5">
                    Share {selectedVerse.reference}
                  </h2>
                  <blockquote className="mb-3">{selectedVerse.text}</blockquote>
                  {shareError && <p className="text-danger" role="alert">{shareError}</p>}
                  {!userEmail ? (
                    <p className="mb-0">
                      <Link to="/login">Log in</Link> to share verses with friends.
                    </p>
                  ) : friendsLoading ? (
                    <p className="mb-0">Loading friends...</p>
                  ) : friends.length === 0 ? (
                    <p className="mb-0">
                      Add a friend before sharing verses. <Link to="/friends">Open Friends</Link>
                    </p>
                  ) : (
                    <form onSubmit={shareVerse}>
                      <label className="form-label" htmlFor="share-verse-note">
                        Add a note (optional)
                      </label>
                      <textarea
                        className="form-control mb-3"
                        id="share-verse-note"
                        maxLength={1000}
                        rows={3}
                        value={shareNote}
                        onChange={(event) => setShareNote(event.target.value)}
                      />
                      <label className="form-label" htmlFor="share-verse-friend">
                        Share with friend
                      </label>
                      <div className="input-group">
                        <select
                          className="form-select"
                          id="share-verse-friend"
                          value={selectedFriendEmail}
                          onChange={(event) => setSelectedFriendEmail(event.target.value)}
                          required
                        >
                          {friends.map((friend) => (
                            <option key={friend.email} value={friend.email}>
                              {friend.username ? `@${friend.username}` : friend.email}
                            </option>
                          ))}
                        </select>
                        <button className="btn btn-primary" type="submit">Share verse</button>
                      </div>
                    </form>
                  )}
                </section>
              )}
            </React.Fragment>
          );
        }

        return null;
      })}

    </article>
  );
}