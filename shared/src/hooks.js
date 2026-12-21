import { useCallback, useEffect, useState } from 'react';

// Loads data for a page. Keeps the previous data while reloading so lists don't flash empty. If a load for
// different deps fails, the old data is dropped: one ticket's or event's data never stands in for another's.
// `loading` is derived: true until the result for the current deps (and reload count) arrives.
export function useAsync(load, deps) {
  const [version, setVersion] = useState(0);
  const source = JSON.stringify(deps);
  const key = `${source}#${version}`;
  const [state, setState] = useState({ data: null, error: null, key: null, source: null });

  useEffect(() => {
    let alive = true;
    load().then(
      (data) => alive && setState({ data, error: null, key, source }),
      (error) => alive && setState((s) => ({ data: s.source === source ? s.data : null, error, key, source })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const setData = useCallback((update) => setState((s) => ({ ...s, data: typeof update === 'function' ? update(s.data) : update })), []);
  return { data: state.data, error: state.error, loading: state.key !== key, reload, setData };
}

export function useDebounced(value, ms = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

export function useDocumentTitle(title) {
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}
