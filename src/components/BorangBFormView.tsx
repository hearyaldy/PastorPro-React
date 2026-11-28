import { useRef, useState } from 'react';
import { CheckCircle2, ClipboardList, Info } from 'lucide-react';
import { BORANG_B_SECTIONS, BORANG_B_TEXT_FIELDS, type BorangBForm } from '../lib/borangB';
import { formatCurrencyRM } from '../lib/exportUtils';

interface Props {
  value: BorangBForm;
  onChange: (field: keyof BorangBForm, value: string | number) => void;
  disabled: boolean;
  saving: boolean;
  status: 'draft' | 'submitted';
  errorMessage?: string;
  onReload?: () => void;
  onSave: () => void;
  onSubmit: () => void;
}

const sectionTitles = [...BORANG_B_SECTIONS.map(section => section.title), 'Additional Information', 'Review your report'];
const shortTitles = ['Membership', 'Baptisms & faith', 'Church services', 'Visitations', 'Special events', 'Literature', 'Tithes & offerings', 'Additional information', 'Review & submit'];
const sectionGuidance = [
  'Use your membership register to record the opening and closing totals, together with changes during the month.',
  'Record baptisms and professions of faith from this month’s church records.',
  'Summarize the services, meetings and Bible studies held during the reporting month.',
  'Include home, hospital and prison visits carried out during the month.',
  'Record weddings, funerals and baby dedications conducted during the month.',
  'Enter the number of books, magazines and tracts distributed during the month.',
  'Enter the monthly totals in Malaysian Ringgit. Check these amounts against your financial records.',
  'Give your numbers context: note other activities, challenges and anything that needs follow-up.',
  'Check every section, including zero values, before submitting. You can return to a section to make changes.',
];

/** Presentation only: storage, autosave and conflict handling stay in BorangBPage. */
export function BorangBFormView({ value, onChange, disabled, saving, status, errorMessage, onReload, onSave, onSubmit }: Props) {
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const review = step === sectionTitles.length - 1;
  const section = BORANG_B_SECTIONS[step];
  const navigate = (next: number) => {
    setStep(next);
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  };

  return <div className="bb-form-layout">
    <aside className="bb-report-rail no-print" aria-label="Report guide">
      <nav className="df-card bb-section-nav" aria-label="Report sections">
        <div className="bb-rail-heading"><ClipboardList size={19} /><h3>Report sections</h3></div>
        <p>Move between sections without losing your entries.</p>
        {sectionTitles.map((title, index) => <button key={title} type="button" aria-label={`Go to ${title}`} aria-current={step === index ? 'step' : undefined} onClick={() => navigate(index)}>
          <span className="bb-step-mark" aria-hidden="true">{index === sectionTitles.length - 1 ? <CheckCircle2 size={17} /> : index + 1}</span>
          <span>{shortTitles[index]}</span>
          {step === index && <span className="bb-current-mark" aria-hidden="true" />}
        </button>)}
      </nav>
      <section className="bb-guidance-card"><div className="bb-rail-heading"><Info size={18} /><h3>A useful monthly record</h3></div><p>Include the whole reporting month. Zero is a valid answer when there is nothing to report.</p><p>Use the notes to explain unusual changes or share follow-up needs.</p></section>
    </aside>
    <div className="bb-form-flow">
      <div className="df-card bb-section-picker no-print">
        <div className="bb-picker-field"><label htmlFor="borang-b-section">Go to section</label>
          <select id="borang-b-section" value={step} onChange={event => navigate(Number(event.target.value))}>{sectionTitles.map((title, index) => <option key={title} value={index}>{title}</option>)}</select>
        </div>
        <div className="df-progress"><span>Section {step + 1} of {sectionTitles.length}</span><progress aria-label="Report section progress" value={step + 1} max={sectionTitles.length} /></div>
      </div>
      <section className="df-section-heading" aria-labelledby="borang-b-section-title">
        <span>{review ? 'Ready for a final check' : `${section ? `${section.fields.length} measures` : '3 optional questions'} · Monthly ministry report`}</span>
        <h3 id="borang-b-section-title" ref={heading} tabIndex={-1}>{sectionTitles[step]}</h3>
        <p>{sectionGuidance[step]}</p>
      </section>
      {review ? <div className="bb-review">
        {BORANG_B_SECTIONS.map((item, index) => <section key={item.title} className="df-card">
          <div className="bb-review-heading"><h4>{item.title}</h4><button type="button" className="df-text-button no-print" aria-label={`Edit ${item.title}`} onClick={() => navigate(index)}>Edit section</button></div>
          <dl>{item.fields.map(([field, label]) => <div key={field}><dt>{label}</dt><dd>{field === 'tithe' || field === 'offerings' ? formatCurrencyRM(value[field]) : value[field]}</dd></div>)}</dl>
        </section>)}
        <section className="df-card"><div className="bb-review-heading"><h4>Additional Information</h4><button type="button" className="df-text-button no-print" aria-label="Edit Additional Information" onClick={() => navigate(7)}>Edit section</button></div><dl>{BORANG_B_TEXT_FIELDS.map(([field, label]) => <div key={field} className="bb-review-text"><dt>{label}</dt><dd>{value[field] || 'No additional information'}</dd></div>)}</dl></section>
      </div> : <fieldset disabled={disabled} aria-label={sectionTitles[step]} className={`bb-questions ${section ? 'bb-numeric-questions' : ''} disabled:opacity-60`}>
        {section ? section.fields.map(([field, label]) => <div key={field} className="df-card df-question">
          <label htmlFor={`borang-b-${field}`} className="df-question-title">{label}</label>
          <div className="df-answer-line">
            {(field === 'tithe' || field === 'offerings') && <span aria-hidden="true">RM</span>}
            <input id={`borang-b-${field}`} type="number" min={0} step={field === 'tithe' || field === 'offerings' ? '0.01' : '1'} inputMode={field === 'tithe' || field === 'offerings' ? 'decimal' : 'numeric'} value={value[field]} onChange={event => onChange(field, Math.max(0, Number(event.target.value) || 0))} />
          </div>
          <p className="bb-answer-hint">{field === 'tithe' || field === 'offerings' ? 'Amount in MYR · 2 decimal places' : field === 'membersBeginning' ? 'Opening membership for this month' : field === 'membersEnd' ? 'Closing membership for this month' : 'Monthly total · enter 0 if none'}</p>
        </div>) : BORANG_B_TEXT_FIELDS.map(([field, label]) => <div key={field} className="df-card df-question">
          <label htmlFor={`borang-b-${field}`} className="df-question-title">{label}<span aria-hidden="true" className="bb-optional">Optional</span></label>
          <textarea id={`borang-b-${field}`} aria-label={label} rows={4} maxLength={10000} value={value[field]} placeholder={field === 'otherActivities' ? 'Share activities that are not covered by the statistics…' : field === 'challenges' ? 'What challenges or support needs should be noted?' : 'Add context or follow-up notes for this month…'} onChange={event => onChange(field, event.target.value)} />
          <p className="bb-answer-hint">{value[field].length.toLocaleString()} / 10,000 characters</p>
        </div>)}
      </fieldset>}
      {review && errorMessage && <div role="alert" className="df-card df-error">{errorMessage}{onReload && <button type="button" className="df-text-button" disabled={saving} onClick={onReload}>Reload Report</button>}</div>}
      <div className="df-form-footer bb-form-actions no-print">
        <button type="button" className="df-text-button bb-save-action" disabled={disabled} onClick={onSave}>Save Draft / Changes</button>
        <div>{step > 0 && <button type="button" className="df-secondary" onClick={() => navigate(step - 1)}>Back</button>}
          {review ? <button type="button" className="df-primary" disabled={disabled} onClick={onSubmit}>{saving ? 'Saving…' : status === 'submitted' ? 'Update Submission' : 'Submit Report'}</button>
            : <button type="button" className="df-primary" onClick={() => navigate(step + 1)}>{step === sectionTitles.length - 2 ? 'Review report' : 'Next'}</button>}
        </div>
      </div>
      <p className="df-footnote">Changes are saved automatically when connected. Saving a draft does not submit your report.</p>
    </div>
  </div>;
}
