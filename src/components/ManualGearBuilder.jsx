import React, { useRef, useState } from 'react';
import positions from '../../tools/equipmentPositions.json';
import GearItemPicker from './GearItemPicker.jsx';
import styles from './ManualGearBuilder.module.css';

export default function ManualGearBuilder({ visible, onEvaluate, onDraftChange, isLoading }) {
  const [draft, setDraft] = useState({});
  const [goal, setGoal] = useState('');
  const [pickerId, setPickerId] = useState(null);
  const slotButtons = useRef({});
  const pickerPosition = positions.find(position => position.id === pickerId);
  const equippedCount = Object.keys(draft).length;
  const characterLevel = Number(goal.match(/level\s+(\d+)/i)?.[1] ?? 34);
  const validLevel = Number.isSafeInteger(characterLevel) && characterLevel > 0;
  const blocksOffhand = Boolean(draft.weapon?.blocksOffhand);
  const offhandConflict = blocksOffhand && Boolean(draft.offhand);
  const exceedsLevel = item => validLevel && item?.minLevel > characterLevel;
  const levelConflict = Object.values(draft).some(exceedsLevel);
  const status = offhandConflict ? 'Resolve the Offhand conflict to evaluate.' :
    !validLevel ? 'Enter a valid character level in the build goal.' :
    levelConflict ? 'Some items exceed the level in your build goal.' :
    !equippedCount ? 'Equip at least one item to evaluate.' :
    !goal.trim() ? 'Enter a build goal to evaluate.' :
    'You can evaluate a partial gearset.';

  function closePicker(position = pickerId) {
    setPickerId(null);
    const focusId = position === 'offhand' && blocksOffhand && !draft.offhand ? 'weapon' : position;
    slotButtons.current[focusId]?.focus();
  }

  function updateItem(position, item) {
    // Keep the player's offhand selection when a new main hand conflicts with it.
    // An existing conflict stays editable until the player chooses what to remove.
    setDraft(previous => {
      const next = { ...previous };
      if (item) next[position] = item;
      else delete next[position];
      return next;
    });
    onDraftChange();
    closePicker(position === 'offhand' && blocksOffhand && !item ? 'weapon' : position);
  }

  function evaluate(event) {
    event.preventDefault();
    if (isLoading || !equippedCount || !goal.trim() || !validLevel || offhandConflict || levelConflict) return;

    // The server resolves authoritative item data and evaluates the fixed selection.
    const selections = Object.fromEntries(Object.entries(draft).map(([position, item]) => [position, item.itemKey]));
    onEvaluate(goal.trim(), selections);
  }

  return (
    <section className={styles.section} aria-labelledby="manual-builder-heading">
      <h2 id="manual-builder-heading">Build a Gearset</h2>
      <p className={styles.hint}>Choose an equipment slot to add or replace an item.</p>

      <div className={styles.workbench} data-picker-open={Boolean(pickerPosition)}>
        <section aria-labelledby="equipment-heading">
          <div className={styles.rowHeading}>
            <h3 id="equipment-heading">Equipment</h3>
            <span className={styles.hint} role="status">{equippedCount} equipped</span>
          </div>
          <div className={styles.slots}>
            {positions.map(({ id, label }) => {
              const item = draft[id];
              const blocked = id === 'offhand' && blocksOffhand;
              const conflict = (blocked && item) || exceedsLevel(item);
              const state = conflict ? 'conflict' : blocked ? 'blocked' : item ? 'filled' : 'empty';
              return (
                <button
                  type="button"
                  key={id}
                  ref={element => { slotButtons.current[id] = element; }}
                  className={styles.slot}
                  data-state={state}
                  aria-expanded={pickerId === id}
                  aria-controls={pickerId === id ? 'gear-item-picker' : undefined}
                  disabled={isLoading || (blocked && !item)}
                  onClick={() => pickerId === id ? closePicker() : setPickerId(id)}
                >
                  <span className={styles.slotLabel}>{label}</span>
                  <span>{item?.name || (blocked ? 'Blocked by Main hand' : '+ Add item')}</span>
                  {conflict && (
                    <span className={styles.conflictText}>
                      {blocked ? 'Equipment conflict' : `Requires level ${item.minLevel}`}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {visible && pickerPosition && (
          <GearItemPicker
            key={pickerId}
            position={pickerPosition}
            draft={draft}
            maxLevel={validLevel ? characterLevel : null}
            blocked={pickerId === 'offhand' && blocksOffhand}
            disabled={isLoading}
            onClose={() => closePicker()}
            onSelect={item => updateItem(pickerId, item)}
            onRemove={() => updateItem(pickerId)}
          />
        )}
      </div>

      {offhandConflict && (
        <div className={styles.conflict}>
          <p role="alert">
            {draft.weapon.name} blocks Offhand. Remove the offhand item or choose a different main hand.
          </p>
          <button type="button" className={styles.button} disabled={isLoading} onClick={() => updateItem('offhand')}>
            Remove offhand
          </button>
        </div>
      )}

      <form className={styles.evaluate} onSubmit={evaluate}>
        <div>
          <label htmlFor="manual-build-goal">Build goal</label>
          <textarea
            id="manual-build-goal"
            rows={2}
            value={goal}
            placeholder="e.g. Level 34 Strength-based fighter focused on Melee Power and PRR"
            aria-describedby="manual-goal-hint"
            disabled={isLoading}
            onChange={event => {
              setGoal(event.target.value);
              onDraftChange();
            }}
          />
          <p id="manual-goal-hint" className={styles.hint}>Used for augment recommendations and stat gaps.</p>
        </div>
        <div className={styles.evaluateAction}>
          <button
            type="submit"
            className={styles.primary}
            aria-describedby="manual-evaluate-status"
            disabled={isLoading || !equippedCount || !goal.trim() || !validLevel || offhandConflict || levelConflict}
          >
            {isLoading ? 'Evaluating…' : 'Evaluate Gearset'}
          </button>
          <p id="manual-evaluate-status" className={styles.hint} role="status">{status}</p>
        </div>
      </form>
    </section>
  );
}
