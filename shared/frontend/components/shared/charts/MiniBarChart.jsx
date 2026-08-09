import { useState } from 'react';

const CHART_HEIGHT = 96;
const BAR_MAX_THICKNESS = 24;

// A small, dependency-free bar chart for single-series magnitude-by-category or
// magnitude-by-day data (task counts, not proportions -- see marks-and-anatomy.md
// for the spec this follows: rounded data-end, hairline baseline, sparing direct
// labels, a per-bar hover/focus tooltip instead of a label on every bar).
export function MiniBarChart({ data, ariaLabel, valueFormatter, defaultColor = 'var(--primary)' }) {
  const [activeIndex, setActiveIndex] = useState(null);
  const values = data.map((item) => Number(item.value) || 0);
  const max = Math.max(1, ...values);
  const slotWidth = 100 / Math.max(1, data.length);
  const barWidth = Math.min(BAR_MAX_THICKNESS, slotWidth * 0.6);
  const format = valueFormatter || ((value) => String(value));

  if (!data.length) return null;

  return (
    <div className="sd-bar-chart" role="img" aria-label={ariaLabel}>
      <div className="sd-bar-chart__plot" style={{ height: CHART_HEIGHT }}>
        {data.map((item, index) => {
          const heightPercent = max > 0 ? (Number(item.value) || 0) / max * 100 : 0;
          const isActive = activeIndex === index;
          return (
            <div
              key={item.label ?? index}
              className="sd-bar-chart__slot"
              style={{ width: `${slotWidth}%` }}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseLeave={() => setActiveIndex((current) => (current === index ? null : current))}
              onFocus={() => setActiveIndex(index)}
              onBlur={() => setActiveIndex((current) => (current === index ? null : current))}
              tabIndex={0}
            >
              {isActive ? (
                <div className="sd-bar-chart__tooltip">
                  <strong>{format(item.value)}</strong>
                  <span>{item.label}</span>
                </div>
              ) : null}
              <div
                className={`sd-bar-chart__bar${isActive ? ' sd-bar-chart__bar--active' : ''}`}
                style={{
                  width: barWidth,
                  height: `${Math.max(2, heightPercent)}%`,
                  background: item.color || defaultColor
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="sd-bar-chart__axis">
        {data.map((item, index) => (
          <span key={item.label ?? index} className="sd-bar-chart__axis-label" style={{ width: `${slotWidth}%` }}>
            {item.shortLabel || item.label}
          </span>
        ))}
      </div>
    </div>
  );
}
