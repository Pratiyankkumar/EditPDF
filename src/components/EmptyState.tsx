import { HOME_URL } from '../links.ts';
import { Logo } from './Logo.tsx';

interface Props {
  busy: boolean;
  onChooseFile(): void;
  onOpenSample(fileName: string, label: string): void;
}

const SAMPLES = [
  { fileName: 'invoice.pdf', label: 'Invoice' },
  { fileName: 'resume.pdf', label: 'Resume' },
];

/** What the user sees before any PDF is open. */
export function EmptyState({ busy, onChooseFile, onOpenSample }: Props) {
  return (
    <main className="empty">
      <a className="empty-home" href={HOME_URL}>
        <Logo />
        EditPDF
      </a>
      <h1>Edit the text in a PDF</h1>
      <p className="empty-lead">Open a PDF, click any line and type. Your file never leaves this device.</p>
      <button type="button" className="button is-primary is-large" onClick={onChooseFile} disabled={busy}>
        {busy ? 'Opening…' : 'Choose a PDF'}
      </button>
      <p className="empty-hint">or drop one anywhere on this page</p>
      <p className="empty-samples">
        No PDF to hand? Try a sample:{' '}
        {SAMPLES.map((sample, i) => (
          <span key={sample.fileName}>
            {i > 0 && ' · '}
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => onOpenSample(sample.fileName, sample.label)}
            >
              {sample.label}
            </button>
          </span>
        ))}
      </p>
    </main>
  );
}
