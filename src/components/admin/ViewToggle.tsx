import { LayoutGrid, List } from 'lucide-react';

export type RecordViewMode = 'card' | 'list';

export function ViewToggle({ view, onChange }: { view: RecordViewMode; onChange: (view: RecordViewMode) => void }) {
  const base = 'p-1.5 rounded-md transition-colors';
  const active = 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs';
  const inactive = 'text-[var(--text-muted)]';
  return (
    <div className="inline-flex gap-1 p-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
      <button
        type="button"
        aria-label="Card view"
        aria-pressed={view === 'card'}
        onClick={() => onChange('card')}
        className={`${base} ${view === 'card' ? active : inactive}`}
      >
        <LayoutGrid className="w-4 h-4" />
      </button>
      <button
        type="button"
        aria-label="List view"
        aria-pressed={view === 'list'}
        onClick={() => onChange('list')}
        className={`${base} ${view === 'list' ? active : inactive}`}
      >
        <List className="w-4 h-4" />
      </button>
    </div>
  );
}
