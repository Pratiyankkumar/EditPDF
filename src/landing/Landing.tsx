import {
  ArrowCounterClockwiseIcon,
  ArrowRightIcon,
  CheckIcon,
  GithubLogoIcon,
  LockKeyIcon,
  PlusIcon,
  ShieldCheckIcon,
  TextAaIcon,
} from '@phosphor-icons/react';
import { useEffect, useRef } from 'react';
import '../styles/tokens.css';
import './landing.css';
import {
  BENEFITS,
  LICENCE_URL,
  PROMISES,
  QUESTIONS,
  REPOSITORY_URL,
  STEPS,
  TAGLINE,
} from './content.ts';
import editorScreenshot from './editor-screenshot.webp';
import { Logo } from './Logo.tsx';
import { Nav } from './Nav.tsx';
import { TaglineReveal } from './TaglineReveal.tsx';

interface Props {
  /** Called when the visitor asks to start editing. */
  onStart(): void;
}

// One icon per benefit, in the order the benefits are written.
const BENEFIT_ICONS = [LockKeyIcon, TextAaIcon, ShieldCheckIcon, ArrowCounterClockwiseIcon];

/** Lets each marked block rise into place the first time it scrolls into view. */
function useScrollReveal() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const blocks = root.current?.querySelectorAll<HTMLElement>('[data-reveal]') ?? [];
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (entry.target as HTMLElement).dataset.revealed = 'true';
          // Each block is revealed once and then left alone.
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -10% 0px' },
    );
    for (const block of blocks) observer.observe(block);
    return () => observer.disconnect();
  }, []);
  return root;
}

function StartButton({ onStart }: Props) {
  return (
    <button type="button" className="lp-button is-primary button-md" onClick={onStart}>
      Edit a PDF
      <ArrowRightIcon size={16} weight="bold" aria-hidden="true" />
    </button>
  );
}

/** The page a first-time visitor sees: what EditPDF does, and one way in. */
export function Landing({ onStart }: Props) {
  const root = useScrollReveal();

  return (
    <div ref={root} className="lp" id="top">
      <a className="lp-skip button-sm" href="#main">
        Skip to content
      </a>
      <Nav onStart={onStart} />

      <main id="main">
        <section className="lp-hero lp-container">
          <h1 className="lp-hero-title" data-reveal>
            {/* The space keeps the words apart on narrow screens, where the line break is switched off. */}
            Edit the text in a PDF <br />
            without uploading it
          </h1>
          <p className="lp-hero-lead title-2" data-reveal>
            EditPDF rewrites the words already on the page and keeps the original font when it can. Everything runs
            in your browser, so your file never leaves your device.
          </p>
          <div className="lp-hero-actions" data-reveal>
            <StartButton onStart={onStart} />
            <p className="lp-hero-proof caption-2">
              Free and open source. No account, no watermark, no upload.{' '}
              <a href={REPOSITORY_URL}>Read the code on GitHub</a>
            </p>
          </div>
          <figure className="lp-shot" data-reveal>
            <img
              src={editorScreenshot}
              width={2400}
              height={1500}
              alt="The EditPDF editor with an invoice open. The payment date is selected and being retyped in place."
            />
          </figure>
        </section>

        <TaglineReveal lines={TAGLINE} />

        <section className="lp-section lp-container" aria-labelledby="benefits-title">
          <div className="lp-section-head" data-reveal>
            <h2 id="benefits-title" className="lp-section-title">
              One wrong line should not cost you a subscription
            </h2>
            <p className="lp-section-lead body-3">
              A typo in a contract. An old date on an invoice. A name spelled wrong on a certificate. Fixing it usually
              means paying for an editor or handing your file to a website you know nothing about. EditPDF does it in
              your browser, for free.
            </p>
          </div>
          <ul className="lp-benefits">
            {BENEFITS.map((benefit, index) => {
              const Icon = BENEFIT_ICONS[index];
              return (
                <li key={benefit.title} className="lp-card" data-reveal>
                  <Icon size={24} aria-hidden="true" className="lp-card-icon" />
                  <h3 className="title-2">{benefit.title}</h3>
                  <p className="body-3">{benefit.detail}</p>
                </li>
              );
            })}
          </ul>
        </section>

        <section id="how-it-works" className="lp-section lp-container" aria-labelledby="steps-title">
          <div className="lp-section-head" data-reveal>
            <h2 id="steps-title" className="lp-section-title">
              Open, type, download
            </h2>
          </div>
          <ol className="lp-steps">
            {STEPS.map((step, index) => (
              <li key={step.title} className="lp-step" data-reveal>
                <span className="lp-step-number caption-3" aria-hidden="true">
                  {index + 1}
                </span>
                <h3 className="title-2">{step.title}</h3>
                <p className="body-3">{step.detail}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="privacy" className="lp-section lp-container" aria-labelledby="proof-title">
          <div className="lp-proof" data-reveal>
            <div className="lp-proof-text">
              <h2 id="proof-title" className="lp-section-title">
                Do not take it on trust. Read the code.
              </h2>
              <p className="lp-section-lead body-3">
                EditPDF is open source under the MIT licence. Every line that touches your file is public, so anyone
                can check that nothing is uploaded and nothing is tracked.
              </p>
              <a className="lp-button is-secondary button-md" href={REPOSITORY_URL}>
                <GithubLogoIcon size={16} weight="bold" aria-hidden="true" />
                View the source on GitHub
              </a>
            </div>
            <ul className="lp-promises">
              {PROMISES.map((promise) => (
                <li key={promise} className="body-2">
                  <CheckIcon size={16} weight="bold" aria-hidden="true" className="lp-promise-icon" />
                  {promise}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="questions" className="lp-section lp-container lp-faq" aria-labelledby="questions-title">
          <div className="lp-section-head" data-reveal>
            <h2 id="questions-title" className="lp-section-title">
              Questions and answers
            </h2>
          </div>
          <div className="lp-questions" data-reveal>
            {QUESTIONS.map((item) => (
              <details key={item.question} className="lp-question" name="questions">
                <summary className="title-3">
                  {item.question}
                  <PlusIcon size={16} weight="bold" aria-hidden="true" className="lp-question-icon" />
                </summary>
                <p className="body-3">
                  {item.answer}
                  {item.link && (
                    <>
                      {' '}
                      <a href={item.link.href}>{item.link.label}</a>
                    </>
                  )}
                </p>
              </details>
            ))}
          </div>
        </section>

        <section className="lp-section lp-container lp-final" aria-labelledby="final-title" data-reveal>
          <h2 id="final-title" className="lp-section-title">
            Got a PDF with one thing wrong?
          </h2>
          <StartButton onStart={onStart} />
          <p className="lp-hero-proof caption-2">Free and open source. No account, no watermark, no upload.</p>
        </section>
      </main>

      <footer className="lp-footer lp-container">
        <p className="lp-footer-brand caption-1">
          <Logo />
          EditPDF, made by Pratiyank Kumar
        </p>
        <ul className="lp-footer-links caption-2">
          <li>
            <a href="#privacy">Privacy</a>
          </li>
          <li>
            <a href={LICENCE_URL}>Licence and terms</a>
          </li>
          <li>
            <a href={REPOSITORY_URL}>GitHub</a>
          </li>
        </ul>
      </footer>
    </div>
  );
}
