import React from 'react';
import { Download, X } from 'lucide-react';
import type { DrillDownData } from '../../types/analytics.types';

function downloadCsvFile(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

interface CsvExportButtonProps {
  filename: string;
  headers: string[];
  getRows: () => (string | number)[][];
  label?: string;
}

export const CsvExportButton: React.FC<CsvExportButtonProps> = ({
  filename,
  headers,
  getRows,
  label = 'CSV',
}) => (
  <button
    type="button"
    onClick={() => downloadCsvFile(filename, headers, getRows())}
    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
  >
    <Download size={13} /> {label}
  </button>
);

interface SectionCardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  rightSlot?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export const SectionCard: React.FC<SectionCardProps> = ({
  title,
  subtitle,
  rightSlot,
  className = '',
  children,
}) => (
  <div className={`p-4 sm:p-5 rounded-xl bg-white border border-slate-200 shadow-xs space-y-3 ${className}`}>
    {(title || rightSlot) && (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          {title && <h2 className="text-sm font-bold text-slate-900">{title}</h2>}
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {rightSlot}
      </div>
    )}
    {children}
  </div>
);

interface DrillDownModalProps {
  item: DrillDownData | null;
  onClose: () => void;
}

export const DrillDownModal: React.FC<DrillDownModalProps> = ({ item, onClose }) => {
  if (!item) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>
        <div className="divide-y divide-slate-100 text-xs">
          {item.rows.map(([k, v]) => (
            <div key={k} className="py-2 flex items-center justify-between gap-3">
              <span className="text-slate-500">{k}</span>
              <span className="font-semibold text-slate-900 text-right">{v}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
