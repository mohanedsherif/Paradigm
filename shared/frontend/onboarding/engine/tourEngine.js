import { driver } from 'driver.js';
import 'driver.js/dist/driver.css';

// Thin wrapper around driver.js that adds the two things Paradigm's guides
// need on top of the library: (1) navigating between pages for multi-page
// workflow guides before highlighting the next step's element, and (2)
// reporting progress/completion/dismissal back to the caller so it can be
// persisted server-side. Missing-element safety (section 20: a hidden or
// permission-gated element is skipped, never crashes the tour) is handled
// natively by driver.js's own `skipMissingElement` + `waitForElement`.
const NAVIGATION_SETTLE_MS = 150;
const ELEMENT_WAIT_MS = 4000;

function buildSteps(guide, translate) {
  return guide.steps.map((step) => ({
    element: step.element || undefined,
    skipMissingElement: true,
    waitForElement: step.element ? ELEMENT_WAIT_MS : 0,
    popover: {
      title: translate(step.titleKey, step.title),
      description: translate(step.descriptionKey, step.description)
    }
  }));
}

export function runGuide({ guide, translate, navigate, startAtIndex = 0, onStepChange, onFinish }) {
  const steps = buildSteps(guide, translate);
  let settled = false;

  function routeFor(index) {
    return guide.steps[index]?.route || null;
  }

  function goTo(index, move) {
    const route = routeFor(index);
    if (route && window.location.pathname !== route) {
      navigate(route);
      window.setTimeout(move, NAVIGATION_SETTLE_MS);
      return;
    }
    move();
  }

  const driverObj = driver({
    animate: true,
    smoothScroll: true,
    allowClose: true,
    allowKeyboardControl: true,
    allowScroll: true,
    overlayColor: 'rgb(6, 10, 20)',
    overlayOpacity: 0.72,
    stagePadding: 6,
    stageRadius: 12,
    popoverClass: 'paradigm-onboarding-popover',
    showProgress: true,
    progressText: 'Step {{current}} of {{total}}',
    nextBtnText: 'Next',
    prevBtnText: 'Back',
    doneBtnText: 'Finish',
    steps,
    onHighlighted: (_element, _step, opts) => onStepChange?.(opts.index ?? 0),
    onNextClick: (_element, _step, opts) => {
      if (opts.driver.isLastStep()) {
        settled = true;
        onFinish?.('completed', opts.index ?? 0);
        opts.driver.destroy();
        return;
      }
      goTo((opts.index ?? 0) + 1, () => opts.driver.moveNext());
    },
    onPrevClick: (_element, _step, opts) => {
      goTo((opts.index ?? 0) - 1, () => opts.driver.movePrevious());
    },
    onDestroyStarted: (_element, _step, opts) => {
      if (!settled) {
        settled = true;
        onFinish?.('dismissed', opts.index ?? 0);
      }
      opts.driver.destroy();
    }
  });

  driverObj.drive(Math.min(Math.max(startAtIndex, 0), steps.length - 1));
  return driverObj;
}
