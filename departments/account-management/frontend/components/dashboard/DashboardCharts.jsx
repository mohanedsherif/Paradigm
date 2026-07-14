import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

const rangeDays = { '7d': 7, '30d': 30, '3m': 90, '6m': 180, year: 365 };
const series = [
  { key: 'events', activityType: 'events' },
  { key: 'studioRequests', activityType: 'studioRequests' },
  { key: 'publishedPackages', activityType: 'publishedPackages' },
];

function buildBuckets(activity, range, language) {
  const days = rangeDays[range] || rangeDays['6m'];
  const bucketCount = days <= 7 ? 7 : days <= 30 ? 5 : days <= 180 ? 6 : 12;
  const bucketDays = Math.ceil(days / bucketCount);
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  const start = new Date(end);
  start.setDate(start.getDate() - days + 1);
  start.setHours(0, 0, 0, 0);
  const formatter = new Intl.DateTimeFormat(language, days <= 30 ? { month: 'short', day: 'numeric' } : { month: 'short' });
  return Array.from({ length: bucketCount }, (_, index) => {
    const bucketStart = new Date(start);
    bucketStart.setDate(bucketStart.getDate() + (index * bucketDays));
    const bucketEnd = new Date(bucketStart);
    bucketEnd.setDate(bucketEnd.getDate() + bucketDays);
    const records = activity.filter((item) => {
      const time = Date.parse(item.date || '');
      return Number.isFinite(time) && time >= bucketStart.getTime() && time < bucketEnd.getTime() && time <= end.getTime();
    });
    const packageRecords = records.filter((item) => item.type === 'publishedPackages');
    return {
      id: bucketStart.toISOString(),
      label: formatter.format(bucketStart),
      events: records.filter((item) => item.type === 'events').length,
      studioRequests: records.filter((item) => item.type === 'studioRequests').length,
      publishedPackages: packageRecords.length,
      packageApprovalRate: packageRecords.length ? Math.round((packageRecords.filter((item) => item.approved).length / packageRecords.length) * 100) : 0,
    };
  });
}

export function OperationalTrendsChart({ activity = [], filters }) {
  const { t, i18n } = useTranslation();
  const [hidden, setHidden] = useState(new Set());
  const filteredActivity = useMemo(() => activity.filter((item) => (
    (!filters.clientId || String(item.clientId) === String(filters.clientId))
    && (!filters.eventId || String(item.eventId) === String(filters.eventId))
  )), [activity, filters.clientId, filters.eventId]);
  const buckets = useMemo(() => buildBuckets(filteredActivity, filters.range, i18n.language), [filteredActivity, filters.range, i18n.language]);
  const maximum = Math.max(1, ...buckets.flatMap((bucket) => series.map((item) => bucket[item.key])));
  const width = 760;
  const height = 264;
  const plot = { left: 46, right: 20, top: 20, bottom: 50 };
  const plotWidth = width - plot.left - plot.right;
  const plotHeight = height - plot.top - plot.bottom;
  const groupWidth = plotWidth / Math.max(1, buckets.length);
  const barWidth = Math.max(5, Math.min(18, (groupWidth - 12) / 3));
  const approvalPath = buckets.map((bucket, index) => {
    const x = plot.left + (index * groupWidth) + (groupWidth / 2);
    const y = plot.top + plotHeight - ((bucket.packageApprovalRate / 100) * plotHeight);
    return `${index ? 'L' : 'M'} ${x.toFixed(2)} ${y.toFixed(2)}`;
  }).join(' ');
  const hasVisibleActivity = buckets.some((bucket) => series.some((item) => bucket[item.key] > 0));

  function toggleSeries(key) {
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  return (
    <section className="am-dashboard-card am-trends" aria-labelledby="am-trends-title">
      <header className="am-dashboard-card__header">
        <div><p className="eyebrow">{t('accountManager.dashboard.analytics')}</p><h3 id="am-trends-title">{t('accountManager.dashboard.operationalTrends')}</h3></div>
        <span className="am-dashboard-card__meta">{t(`accountManager.dashboard.ranges.${filters.range}`)}</span>
      </header>
      {!hasVisibleActivity ? <div className="am-chart-empty">{t('accountManager.dashboard.noTrendActivity')}</div> : (
        <div className="am-chart-wrap">
          <svg className="am-combination-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby="am-trends-title am-trends-description">
            <desc id="am-trends-description">{t('accountManager.dashboard.operationalTrendsDescription')}</desc>
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = plot.top + (plotHeight * ratio);
              return <g key={ratio}><line className="am-chart-gridline" x1={plot.left} x2={width - plot.right} y1={y} y2={y} /><text className="am-chart-axis-label" x={plot.left - 10} y={y + 4} textAnchor="end">{Math.round(maximum * (1 - ratio))}</text></g>;
            })}
            {buckets.map((bucket, bucketIndex) => {
              const baseX = plot.left + (bucketIndex * groupWidth) + ((groupWidth - (barWidth * 3)) / 2);
              return <g key={bucket.id}>
                {series.map((item, seriesIndex) => {
                  const value = bucket[item.key];
                  const barHeight = (value / maximum) * plotHeight;
                  return hidden.has(item.key) ? null : <rect
                    key={item.key}
                    className={`am-chart-bar am-chart-bar--${seriesIndex + 1}`}
                    x={baseX + (seriesIndex * barWidth)} y={plot.top + plotHeight - barHeight}
                    width={Math.max(3, barWidth - 2)} height={Math.max(value ? 2 : 0, barHeight)} rx="3"
                    tabIndex="0" role="img"
                    aria-label={`${bucket.label}, ${t(`accountManager.dashboard.series.${item.key}`)}: ${value}`}
                  ><title>{`${bucket.label} · ${t(`accountManager.dashboard.series.${item.key}`)}: ${value}`}</title></rect>;
                })}
                <text className="am-chart-axis-label" x={plot.left + (bucketIndex * groupWidth) + (groupWidth / 2)} y={height - 22} textAnchor="middle">{bucket.label}</text>
              </g>;
            })}
            {!hidden.has('packageApprovalRate') ? <>
              <path className="am-chart-line" d={approvalPath} />
              {buckets.map((bucket, index) => {
                const x = plot.left + (index * groupWidth) + (groupWidth / 2);
                const y = plot.top + plotHeight - ((bucket.packageApprovalRate / 100) * plotHeight);
                return <circle key={bucket.id} className="am-chart-line-point" cx={x} cy={y} r="5" tabIndex="0" role="img" aria-label={`${bucket.label}, ${t('accountManager.dashboard.series.packageApprovalRate')}: ${bucket.packageApprovalRate}%`}><title>{`${bucket.label} · ${t('accountManager.dashboard.series.packageApprovalRate')}: ${bucket.packageApprovalRate}%`}</title></circle>;
              })}
            </> : null}
          </svg>
          <div className="am-chart-legend" aria-label={t('accountManager.dashboard.chartLegend')}>
            {[...series.map((item, index) => ({ ...item, index })), { key: 'packageApprovalRate', index: 3 }].map((item) => <button key={item.key} type="button" className={hidden.has(item.key) ? 'is-muted' : ''} aria-pressed={!hidden.has(item.key)} onClick={() => toggleSeries(item.key)}><i className={`am-chart-key am-chart-key--${item.index + 1}`} />{t(`accountManager.dashboard.series.${item.key}`)}</button>)}
          </div>
          <table className="sr-only"><caption>{t('accountManager.dashboard.operationalTrends')}</caption><thead><tr><th>{t('accountManager.dashboard.period')}</th>{series.map((item) => <th key={item.key}>{t(`accountManager.dashboard.series.${item.key}`)}</th>)}<th>{t('accountManager.dashboard.series.packageApprovalRate')}</th></tr></thead><tbody>{buckets.map((bucket) => <tr key={bucket.id}><th>{bucket.label}</th>{series.map((item) => <td key={item.key}>{bucket[item.key]}</td>)}<td>{bucket.packageApprovalRate}%</td></tr>)}</tbody></table>
        </div>
      )}
    </section>
  );
}

export function WorkflowDistributionChart({ data = [], onSelect, selectedStatus }) {
  const { t } = useTranslation();
  const total = data.reduce((sum, item) => sum + Number(item.count || 0), 0);
  const circumference = 2 * Math.PI * 48;
  let offset = 0;
  return (
    <section className="am-dashboard-card am-distribution" aria-labelledby="am-distribution-title">
      <header className="am-dashboard-card__header"><div><p className="eyebrow">{t('accountManager.dashboard.workflow')}</p><h3 id="am-distribution-title">{t('accountManager.dashboard.workflowBreakdown')}</h3></div></header>
      {!total ? <div className="am-chart-empty">{t('accountManager.dashboard.noDistribution')}</div> : <div className="am-donut-layout">
        <div className="am-donut-wrap">
          <svg className="am-donut" viewBox="0 0 132 132" role="img" aria-label={t('accountManager.dashboard.workflowBreakdown')}>
            <circle className="am-donut-track" cx="66" cy="66" r="48" />
            {data.map((item, index) => {
              const length = (item.count / total) * circumference;
              const currentOffset = offset;
              offset += length;
              const percentage = Math.round((item.count / total) * 100);
              return <circle key={item.status} className={`am-donut-segment am-donut-segment--${(index % 6) + 1} ${selectedStatus === item.status ? 'is-selected' : ''}`} cx="66" cy="66" r="48" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-currentOffset} tabIndex="0" role="button" onClick={() => onSelect?.(item.status)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect?.(item.status); } }} aria-label={`${t(`accountManager.dashboard.stages.${item.status}`)}: ${item.count}, ${percentage}%`}><title>{`${t(`accountManager.dashboard.stages.${item.status}`)} · ${item.count} (${percentage}%)`}</title></circle>;
            })}
          </svg>
          <div className="am-donut-total"><strong>{total}</strong><span>{t('accountManager.dashboard.workItems')}</span></div>
        </div>
        <ul className="am-donut-legend">{data.map((item, index) => { const percentage = Math.round((item.count / total) * 100); return <li key={item.status}><button type="button" className={selectedStatus === item.status ? 'is-selected' : ''} onClick={() => onSelect?.(item.status)}><i className={`am-chart-key am-chart-key--${(index % 6) + 1}`} /><span>{t(`accountManager.dashboard.stages.${item.status}`)}</span><strong>{item.count} · {percentage}%</strong></button></li>; })}</ul>
      </div>}
    </section>
  );
}
