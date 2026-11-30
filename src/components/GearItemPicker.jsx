import React, { useEffect, useRef, useState } from 'react';
import positions from '../../tools/equipmentPositions.json';
import styles from './ManualGearBuilder.module.css';

const CATALOG_URL = '/.netlify/functions/gearCatalog';

export default function GearItemPicker({ position, draft, maxLevel, blocked, disabled, onClose, onSelect, onRemove }) {
  const [filters, setFilters] = useState({ q: '', maxLevel: maxLevel ?? '', effect: '', set: '', subtype: '' });
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState(null);
  const searchRef = useRef(null);
  const query = new URLSearchParams({ position: position.id, ...filters, page }).toString();
  const requestKey = query + ':' + attempt;
  const loading = response?.key !== requestKey;
  const current = draft[position.id];
  const subtypes = response?.subtypes || [];
  const pages = response?.pageSize ? Math.ceil(response.total / response.pageSize) : 0;

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  useEffect(() => {
    // Debounce typing and cancel requests when changing filters or equipment positions.
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await fetch(CATALOG_URL + '?' + query, { signal: controller.signal });
        const data = await result.json();
        if (!result.ok) throw new Error(data.error || 'Unable to search the gear catalog.');
        if (!controller.signal.aborted) setResponse({ ...data, key: requestKey });
      } catch (error) {
        if (!controller.signal.aborted) setResponse({ key: requestKey, error: error.message });
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, requestKey]);

  function filter(name, value) {
    setPage(1);
    setFilters(previous => ({ ...previous, [name]: value }));
  }

  function itemAction(item) {
    if (current?.itemKey === item.itemKey) return { label: 'Equipped', unavailable: true };
    const other = positions.find(({ id }) => id !== position.id && draft[id]?.itemKey === item.itemKey);
    if (other) return { label: 'In ' + other.label, unavailable: true };
    if (blocked) return { label: 'Offhand blocked', unavailable: true };
    if (maxLevel && item.minLevel > maxLevel) return { label: 'Requires level ' + item.minLevel, unavailable: true };
    return { label: current ? 'Replace' : 'Equip', unavailable: false };
  }

  return (
    <section
      id="gear-item-picker"
      className={styles.picker}
      aria-labelledby="gear-picker-heading"
      onKeyDown={event => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className={styles.rowHeading}>
        <h3 id="gear-picker-heading">Choose Gear for {position.label}</h3>
        <button type="button" className={styles.button} onClick={onClose}>Close</button>
      </div>
      {current && (
        <div className={styles.currentItem}>
          <span>Equipped: {current.name}</span>
          <button type="button" className={styles.button} disabled={disabled} onClick={onRemove}>
            Remove
          </button>
        </div>
      )}

      <div className={styles.filters}>
        <label>
          Item name
          <input type="search" ref={searchRef} maxLength={120} value={filters.q}
            onChange={event => filter('q', event.target.value)} />
        </label>
        <label>
          Max item level
          <input type="number" min="1" step="1" value={filters.maxLevel}
            placeholder="Any" onChange={event => filter('maxLevel', event.target.value)} />
        </label>
      </div>
      <details className={styles.moreFilters}>
        <summary>More filters</summary>
        <div className={styles.filters}>
          <label>
            Effect
            <input type="search" maxLength={120} value={filters.effect}
              onChange={event => filter('effect', event.target.value)} />
          </label>
          <label>
            Set
            <input type="search" maxLength={120} value={filters.set}
              onChange={event => filter('set', event.target.value)} />
          </label>
          {subtypes.length > 0 && (
            <label>
              Subtype
              <select value={filters.subtype} onChange={event => filter('subtype', event.target.value)}>
                <option value="">Any subtype</option>
                {subtypes.map(subtype => <option key={subtype} value={subtype}>{subtype.replaceAll('_', ' ')}</option>)}
              </select>
            </label>
          )}
        </div>
      </details>

      <div className={styles.matches} aria-busy={loading}>
        {loading ? <p className={styles.hint} role="status">Searching catalog…</p> :
          response.error ? (
            <div className={styles.currentItem}>
              <p role="alert" className={styles.conflictText}>{response.error}</p>
              <button type="button" className={styles.button} onClick={() => setAttempt(previous => previous + 1)}>
                Retry
              </button>
            </div>
          ) : (
            <>
              <p className={styles.hint} role="status">
                {response.total ? `${response.total} ${response.total === 1 ? 'match' : 'matches'}` : 'No items match these filters.'}
              </p>
              <ul className={styles.itemList}>
                {response.items.map(item => {
                  const { label, unavailable } = itemAction(item);
                  const info = [item.minLevel && 'ML ' + item.minLevel, ...item.sets].filter(Boolean).join(' · ');
                  return (
                    <li key={item.itemKey}>
                      <details className={styles.item}>
                        <summary><strong>{item.name}</strong>{info && <span className={styles.hint}>{info}</span>}</summary>
                        {item.effects.length ? (
                          <ul className={styles.effectList}>{item.effects.map(effect => <li key={effect}>{effect}</li>)}</ul>
                        ) : <p className={styles.hint}>No catalog effects listed.</p>}
                      </details>
                      <button type="button" className={styles.button} disabled={disabled || unavailable}
                        aria-label={label + ' ' + item.name} onClick={() => onSelect(item)}>
                        {label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
      </div>
      {pages > 1 && (
        <nav className={styles.pagination} aria-label="Item search pages">
          <button type="button" className={styles.button} disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <span className={styles.hint}>Page {page} of {pages}</span>
          <button type="button" className={styles.button} disabled={loading || page >= pages} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </nav>
      )}
    </section>
  );
}
