import React, { useState, useCallback } from 'react';
import PlannerForm from './components/PlannerForm.jsx';
import ManualGearBuilder from './components/ManualGearBuilder.jsx';
import GearResults from './components/GearResults.jsx';
import AdvisorReport from './components/AdvisorReport.jsx';
import DDOChatbot from './components/DDOChatbot.jsx';
import Account from './components/Account.jsx';
import SaveBuild from './components/SaveBuild.jsx';
import styles from './App.module.css';

const PLAN_GEAR_URL = '/.netlify/functions/planGear';
const ADVISOR_URL = '/.netlify/functions/advisor';
const replaceBuildId = new URLSearchParams(window.location.search).get('replaceBuild');
const idlePlan = { status: 'idle' };

function PlanResults({ summary }) {
  const [advisorState, setAdvisorState] = useState('idle'); // idle | loading | done | error
  const [advice, setAdvice] = useState(null);
  const [advisorError, setAdvisorError] = useState(null);

  const handleGetAdvice = useCallback(async () => {
    setAdvisorState('loading');
    setAdvice(null);
    setAdvisorError(null);

    try {
      const res = await fetch(ADVISOR_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ summary })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || `Server error ${res.status}`);
      }

      setAdvice(data.advice);
      setAdvisorState('done');
    } catch (err) {
      setAdvisorError(err.message);
      setAdvisorState('error');
    }
  }, [summary]);

  return (
    <>
      <SaveBuild summary={summary} replaceId={replaceBuildId} />
      <GearResults summary={summary} onGetAdvice={handleGetAdvice} advisorState={advisorState} />
      {advisorState === 'error' && (
        <div className={styles.errorBanner} role="alert">
          <strong>Advisor failed:</strong> {advisorError}
        </div>
      )}
      {advisorState === 'done' && advice && <AdvisorReport advice={advice} />}
    </>
  );
}

export default function App() {
  const [mode, setMode] = useState('automatic');
  const [plans, setPlans] = useState({ automatic: idlePlan, manual: idlePlan });
  const plan = plans[mode];

  const handlePlan = useCallback(async (goal, selections) => {
    // Keep each mode's result with its inputs even when the player switches modes mid-request.
    const source = selections === undefined ? 'automatic' : 'manual';
    const updatePlan = next => setPlans(previous => ({ ...previous, [source]: next }));
    updatePlan({ status: 'loading' });

    try {
      const res = await fetch(PLAN_GEAR_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal, selections })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
      updatePlan({ status: 'done', summary: data.summary });
    } catch (error) {
      updatePlan({ status: 'error', error: error.message });
    }
  }, []);

  function resetManualPlan() {
    // Draft edits invalidate completed evaluation and advice together.
    setPlans(previous => previous.manual === idlePlan ? previous : { ...previous, manual: idlePlan });
  }

  return (
    <div className={styles.app}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.logo}>
            <span className={styles.logoIcon}>⚔</span>
            <span className={styles.logoText}>DDO Codex</span>
            <span className={styles.logoBadge}>Gear Planner</span>
          </div>
          <p className={styles.tagline}>
            AI-powered gear optimization for Dungeons &amp; Dragons Online
          </p>
          <Account />
        </div>
      </header>

      <main className={styles.main}>
        {replaceBuildId && (
          <p>Create a new plan to replace your saved gearset. <a href="/builds">Cancel replacement</a></p>
        )}
        <div className={styles.plannerModes} role="group" aria-label="Planning method">
          <button type="button" aria-pressed={mode === 'automatic'} onClick={() => setMode('automatic')}>
            Automatic Planner
          </button>
          <button type="button" aria-pressed={mode === 'manual'} onClick={() => setMode('manual')}>
            Manual Builder
          </button>
        </div>
        <div hidden={mode !== 'automatic'}>
          <PlannerForm onSubmit={handlePlan} isLoading={plans.automatic.status === 'loading'} />
        </div>
        <div hidden={mode !== 'manual'}>
          <ManualGearBuilder
            visible={mode === 'manual'}
            onEvaluate={handlePlan}
            onDraftChange={resetManualPlan}
            isLoading={plans.manual.status === 'loading'}
          />
        </div>

        {plan.status === 'error' && (
          <div className={styles.errorBanner} role="alert">
            <strong>{mode === 'manual' ? 'Evaluation failed:' : 'Planning failed:'}</strong> {plan.error}
          </div>
        )}

        {plan.status === 'loading' && (
          <div className={styles.loadingBanner} aria-live="polite">
            <span className={styles.spinner} aria-hidden="true" />
            {mode === 'manual'
              ? 'Evaluating selected items, planning augments, and checking the gearset…'
              : 'Running gear planner — searching items, scoring augments, validating build…'}
          </div>
        )}

        {plan.status === 'done' && plan.summary && <PlanResults key={mode} summary={plan.summary} />}
      </main>

      <footer className={styles.footer}>
        <p>
          Data sourced from{' '}
          <a href="https://ddowiki.com" target="_blank" rel="noopener noreferrer">
            DDO Wiki
          </a>
          . Not affiliated with Standing Stone Games.
        </p>
      </footer>

      <DDOChatbot />
    </div>
  );
}
