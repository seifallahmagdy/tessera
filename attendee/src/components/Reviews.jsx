import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { BadgeCheck, MessageSquare, RefreshCw, Sparkles, Star, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useAuth } from '@tessera/shared/auth.jsx';
import { MIN_COMMENTS_FOR_SUMMARY } from '@tessera/shared/constants.js';
import { plural, timeAgo } from '@tessera/shared/format.js';
import { useAsync } from '@tessera/shared/hooks.js';
import { Alert, Avatar, Badge, Button, Card, cx, Skeleton, Stars, Textarea, useToast } from '@tessera/shared/ui.jsx';
import { api } from '../api.js';

function RateEvent({ event, viewer, onRated }) {
  const { user } = useAuth();
  const toast = useToast();
  const [hover, setHover] = useState(0);
  const [saving, setSaving] = useState(false);
  const current = viewer?.myRating ?? 0;

  async function rate(stars) {
    setSaving(true);
    try {
      const result = await api.put(`/events/${event.id}/rating`, { stars });
      onRated(result);
      toast(current ? 'Rating updated' : 'Thanks for rating this event');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  if (!user) {
    return (
      <p className="text-[15px] text-muted">
        <Link to={`/login?next=/events/${event.id}`} className="font-semibold text-primary-ink hover:underline">Sign in</Link> to rate events you've attended.
      </p>
    );
  }
  if (!viewer?.attended) {
    return <p className="text-[15px] text-muted">You can rate this event after your ticket has been scanned at the entrance.</p>;
  }
  return (
    <div>
      <p className="mb-2 text-sm font-medium">{current ? 'Your rating' : 'How was it?'}</p>
      <div role="radiogroup" aria-label="Your rating" className="flex gap-1" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={current === n}
            aria-label={plural(n, 'star')}
            disabled={saving}
            onClick={() => rate(n)}
            onMouseEnter={() => setHover(n)}
            className="grid size-11 place-items-center rounded-xl transition-colors hover:bg-raised"
          >
            <Star className={cx('size-7 transition-transform', n <= (hover || current) ? 'scale-110 fill-gold text-gold' : 'text-muted/50')} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}

// Mounted with a key made of the event and its newest comment (see Reviews), so switching event or adding a
// comment starts it afresh, and an answer that arrives late for the old one has nowhere to go.
function AiSummary({ eventId, commentCount }) {
  const { user } = useAuth();
  const [state, setState] = useState({ status: 'idle' });
  const enough = commentCount >= MIN_COMMENTS_FOR_SUMMARY;

  // Show a summary that already exists for these comments. This only reads: it never calls the AI.
  useEffect(() => {
    if (!user?.id || !enough) return;
    api.get(`/events/${eventId}/summary`).then(
      (saved) => saved.status === 'ready' && setState((current) => (current.status === 'idle' ? saved : current)),
      () => {}, // the button below still works, and reports any problem
    );
  }, [eventId, enough, user?.id]);

  async function generate() {
    setState({ status: 'loading' });
    try {
      setState(await api.post(`/events/${eventId}/summary`));
    } catch (error) {
      setState({ status: 'error', error });
    }
  }

  return (
    <Card className="relative overflow-hidden p-4 sm:p-5">
      <div className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-primary/15 blur-3xl" aria-hidden="true" />
      <div className="relative flex flex-wrap items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-primary to-accent text-white">
          <Sparkles className="size-4" aria-hidden="true" />
        </span>
        <h3 className="font-semibold">What attendees are saying</h3>
        <Badge tone="primary" className="ml-auto">AI-generated</Badge>
      </div>

      <div className="relative mt-3 text-[15px]" aria-live="polite">
        {state.status === 'idle' &&
          (!enough ? (
            <p className="text-muted">A summary is available once there are at least {MIN_COMMENTS_FOR_SUMMARY} comments ({commentCount} so far).</p>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-muted">Get a quick, balanced overview of {plural(commentCount, 'comment')}.</p>
              {user ? (
                <Button size="sm" variant="secondary" icon={Sparkles} onClick={generate}>Summarize comments</Button>
              ) : (
                <Button as={Link} size="sm" variant="secondary" to={`/login?next=/events/${eventId}`}>Sign in to summarize</Button>
              )}
            </div>
          ))}

        {state.status === 'loading' && (
          <div className="space-y-2" role="status" aria-label="Generating summary">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-3/5" />
            <p className="pt-1 text-sm text-muted">Reading {plural(commentCount, 'comment')}…</p>
          </div>
        )}

        {state.status === 'ready' && (
          <div className="animate-rise">
            <Badge tone={{ positive: 'success', mixed: 'warning', negative: 'danger' }[state.sentiment]} className="mb-2.5">
              {{ positive: 'Mostly positive', mixed: 'Mixed opinions', negative: 'Mostly negative' }[state.sentiment]}
            </Badge>
            <p className="leading-relaxed">{state.overview}</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {[
                ['Liked', state.positives, ThumbsUp, 'text-success'],
                ['Criticised', state.negatives, ThumbsDown, 'text-danger'],
              ].map(([title, items, Icon, color]) => (
                <div key={title}>
                  <p className={cx('mb-1.5 flex items-center gap-1.5 text-sm font-semibold', color)}>
                    <Icon className="size-4" aria-hidden="true" /> {title}
                  </p>
                  {items.length ? (
                    <ul className="space-y-1 text-sm text-ink/85">
                      {items.map((p) => <li key={p} className="flex gap-2"><span className="text-muted" aria-hidden="true">•</span>{p}</li>)}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted">Nothing mentioned.</p>
                  )}
                </div>
              ))}
            </div>
            <p className="mt-4 border-t border-line pt-3 text-xs text-muted">
              Generated by AI from{' '}
              {state.summarizedCount < state.commentCount
                ? `the ${state.summarizedCount} most recent of ${state.commentCount} comments`
                : plural(state.commentCount, 'comment')}
              , {timeAgo(state.generatedAt)}. It can be wrong, so read the comments below for the full picture.
            </p>
          </div>
        )}

        {state.status === 'insufficient' && (
          <p className="text-muted">Not enough comments yet: {state.commentCount} of the {state.minimum} needed for a fair summary.</p>
        )}

        {state.status === 'not_configured' && (
          <Alert tone="neutral" title="AI summaries aren't switched on for this site">
            The server has no AI provider key configured, so no summary was generated. Administrators can enable it by setting <code className="font-mono text-xs">GEMINI_API_KEY</code>.
          </Alert>
        )}

        {state.status === 'error' && (
          <Alert action={<Button size="sm" variant="secondary" icon={RefreshCw} onClick={generate}>Try again</Button>}>{state.error.message}</Alert>
        )}
      </div>
      <p className="relative mt-3 text-xs text-muted">
        To write a summary, the event title and comment text are sent to Google's Gemini, an outside AI service that may keep and use them under Google's terms. Commenters' names, emails and ratings are not included.
      </p>
    </Card>
  );
}

function CommentForm({ eventId, onPosted }) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { comment } = await api.post(`/events/${eventId}/comments`, { body });
      onPosted(comment);
      setBody('');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-2">
      <Textarea
        label="Add a comment"
        rows={3}
        maxLength={1000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Share what you thought, or ask other attendees a question"
        error={error?.message}
        hint={`${body.length}/1000`}
      />
      <div className="flex justify-end">
        <Button type="submit" loading={busy} disabled={body.trim().length < 2}>Post comment</Button>
      </div>
    </form>
  );
}

export default function Reviews({ event, onRated }) {
  const { user } = useAuth();
  const toast = useToast();
  const { data: comments, error, loading, reload, setData } = useAsync(() => api.get(`/events/${event.id}/comments`).then((r) => r.comments), [event.id, user?.id]);

  return (
    <section aria-labelledby="reviews-title" className="mt-10 space-y-4">
      <h2 id="reviews-title" className="text-xl font-semibold">Ratings &amp; comments</h2>

      <Card className="grid gap-5 p-4 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-8 sm:p-5">
        <div className="flex items-center gap-4 sm:block">
          <p className="font-display text-5xl font-bold leading-none">{event.avgRating ?? '–'}</p>
          <div className="sm:mt-2">
            <Stars value={event.avgRating ?? 0} />
            <p className="mt-1 text-sm text-muted">{event.ratingCount ? plural(event.ratingCount, 'rating') : 'No ratings yet'}</p>
          </div>
        </div>
        <div className="border-t border-line pt-4 sm:border-l sm:border-t-0 sm:pl-8 sm:pt-0">
          <RateEvent event={event} viewer={event.viewer} onRated={onRated} />
        </div>
      </Card>

      <AiSummary key={`${event.id}:${comments?.[0]?.id ?? 0}`} eventId={event.id} commentCount={comments?.length ?? 0} />

      <Card className="p-4 sm:p-5">
        {user ? (
          <CommentForm
            eventId={event.id}
            onPosted={(c) => {
              setData((list) => [c, ...(list ?? [])]);
              toast('Comment posted');
            }}
          />
        ) : (
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[15px] text-muted">Join the conversation about this event.</p>
            <Button as={Link} variant="secondary" size="sm" to={`/login?next=/events/${event.id}`}>Sign in to comment</Button>
          </div>
        )}

        <div className="mt-2">
          {loading && !comments ? (
            <div className="space-y-4 pt-4">
              {[0, 1].map((i) => <Skeleton key={i} className="h-16" />)}
            </div>
          ) : error && !comments ? (
            <Alert className="mt-4" action={<Button size="sm" variant="secondary" onClick={reload}>Try again</Button>}>{error.message}</Alert>
          ) : comments.length === 0 ? (
            <p className="flex items-center gap-2 pt-5 text-[15px] text-muted">
              <MessageSquare className="size-5" aria-hidden="true" /> No comments yet. Be the first to share your thoughts.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {comments.map((c) => (
                <li key={c.id} className="flex gap-3 py-4">
                  <Avatar name={c.authorName} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold">{c.authorName}</span>
                      {c.mine && <Badge>You</Badge>}
                      {c.attended && <Badge tone="success" icon={BadgeCheck}>Attended</Badge>}
                      {c.stars && <Stars value={c.stars} size="size-3.5" />}
                      <span className="text-xs text-muted">{timeAgo(c.createdAt)}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-line break-words text-[15px] leading-relaxed text-ink/90">{c.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </section>
  );
}
