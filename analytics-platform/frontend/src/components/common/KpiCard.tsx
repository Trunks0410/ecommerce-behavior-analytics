import React from 'react';

export const MiniSparkline: React.FC<{ data?: number[]; color?: string }> = ({
  data,
  color = '#F97316',
}) => {
  if (!data || data.length < 2) return null;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const span = Math.max(1, max - min);
  const pts = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * 80;
      const y = 22 - ((v - min) / span) * 18;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width="80" height="24" className="shrink-0 opacity-85">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
};

interface PrimaryKpiCardProps {
  label: string;
  value: string | number;
  sub: string;
  delta?: number;
  valueColor?: string;
  sparkData?: number[];
  sparkColor?: string;
}

export const PrimaryKpiCard: React.FC<PrimaryKpiCardProps> = ({
  label,
  value,
  sub,
  delta = 0,
  valueColor = 'text-[#1E293B]',
  sparkData = [],
  sparkColor = '#F97316',
}) => {
  const numDelta = Number(delta) || 0;
  const isUp = numDelta > 0;
  const isDown = numDelta < 0;
  const badgeClass = isUp
    ? 'bg-emerald-50 text-emerald-700'
    : isDown
    ? 'bg-rose-50 text-rose-700'
    : 'bg-slate-100 text-slate-500';
  return (
    <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-500">{label}</div>
        <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold font-mono shrink-0 ${badgeClass}`}>
          {isUp ? `▲ +${numDelta}%` : isDown ? `▼ ${numDelta}%` : '0%'}
        </span>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className={`text-2xl font-bold font-mono ${valueColor}`}>{value}</div>
        <MiniSparkline data={sparkData} color={sparkColor} />
      </div>
      {sub && <div className="text-[11px] text-slate-500 mt-1.5">{sub}</div>}
    </div>
  );
};

interface SecondaryKpiCardProps {
  label: string;
  value: string | number;
  delta?: number;
  valueColor?: string;
}

export const SecondaryKpiCard: React.FC<SecondaryKpiCardProps> = ({
  label,
  value,
  delta,
  valueColor = 'text-slate-900',
}) => {
  const hasDelta = typeof delta === 'number';
  const numDelta = Number(delta ?? 0);
  const isUp = numDelta > 0;
  const isDown = numDelta < 0;
  const deltaColor = isUp ? 'text-emerald-600' : isDown ? 'text-rose-600' : 'text-slate-400';
  return (
    <div className="p-4 rounded-xl bg-white border border-slate-200">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500 font-semibold">{label}</span>
        {hasDelta && (
          <span className={`text-[10px] font-mono font-bold ${deltaColor}`}>
            {isUp ? `▲ +${numDelta}%` : isDown ? `▼ ${numDelta}%` : '0%'}
          </span>
        )}
      </div>
      <div className={`text-lg font-bold font-mono mt-1 ${valueColor}`}>{value}</div>
    </div>
  );
};
