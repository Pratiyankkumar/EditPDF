import {
  ArrowCounterClockwiseIcon,
  ArrowRightIcon,
  CheckIcon,
  CheckSquareIcon,
  CursorTextIcon,
  DevicesIcon,
  GithubLogoIcon,
  HighlighterIcon,
  ImageIcon,
  LockKeyIcon,
  PaintBrushBroadIcon,
  PencilSimpleIcon,
  ShieldCheckIcon,
  SignatureIcon,
  TextAaIcon,
  TextTIcon,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import '../styles/base.css';
import './landing.css';
import { Logo } from '../components/Logo.tsx';
import { EDITOR_URL } from '../links.ts';
import { visitCount } from '../visits.ts';
import {
  BENEFITS,
  FEATURES,
  LICENCE_URL,
  PRODUCT_HUNT_URL,
  PROMISES,
  QUESTIONS,
  REPOSITORY_URL,
  STEPS,
  TAGLINE,
} from './content.ts';
import editorScreenshot from './editor-screenshot.webp';
import { Nav } from './Nav.tsx';
import { Questions } from './Questions.tsx';
import { TaglineReveal } from './TaglineReveal.tsx';

// One icon per feature, in the order the features are written. They are the icons of the editor's own toolbar.
const FEATURE_ICONS = [
  CursorTextIcon,
  TextTIcon,
  SignatureIcon,
  ImageIcon,
  HighlighterIcon,
  PencilSimpleIcon,
  PaintBrushBroadIcon,
  CheckSquareIcon,
];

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

/** The page's one action: a link to the editor. */
function StartLink() {
  return (
    <a className="lp-button is-primary button-md" href={EDITOR_URL}>
      Edit a PDF
      <ArrowRightIcon size={16} weight="bold" aria-hidden="true" className="lp-button-arrow" />
    </a>
  );
}

/**
 * A way to the launch on Product Hunt. It is drawn here, not loaded from
 * Product Hunt as their own badge is, so a visit to this page is not told to
 * Product Hunt. That is why it shows no count of votes.
 */
function ProductHuntLink() {
  return (
    <a className="lp-hunt" href={PRODUCT_HUNT_URL}>
      <svg viewBox="0 0 40 40" width="32" height="32" aria-hidden="true">
        <circle cx="20" cy="20" r="20" fill="#da552f" />
        <path fill="#fff" d="M22.667 20H17v-6h5.667a3 3 0 0 1 0 6m0-10H13v20h4v-6h5.667a7 7 0 1 0 0-14" />
      </svg>
      <span className="lp-hunt-words">
        {/* The space is for those who hear the two lines read as one. */}
        <span className="lp-hunt-lead caption-3">Find us on </span>
        <span className="lp-hunt-name body-1">Product Hunt</span>
      </span>
    </a>
  );
}

/**
 * How many times this page has been opened, as the counter has it. It keeps
 * its place while the number is on its way, so the badge beside it does not
 * jump, and goes when the counter does not answer.
 */
function VisitCount() {
  // Not yet known while undefined; null when the counter does not say.
  const [count, setCount] = useState<number | null>();
  useEffect(() => {
    let wanted = true;
    void visitCount('/').then((found) => {
      if (wanted) setCount(found);
    });
    return () => {
      wanted = false;
    };
  }, []);
  if (count === null) return null;
  const waiting = count === undefined;
  return (
    <p className="lp-visits" data-waiting={waiting || undefined} aria-hidden={waiting || undefined}>
      <span className="lp-visits-mark">
        <DevicesIcon size={18} weight="bold" aria-hidden="true" />
      </span>
      <span className="lp-hunt-words">
        {/* The space is for those who hear the two lines read as one. */}
        <span className="lp-hunt-lead caption-3">Opened </span>
        <span className="lp-visits-number body-1">
          {(count ?? 0).toLocaleString('en')} {count === 1 ? 'time' : 'times'}
        </span>
      </span>
    </p>
  );
}

/** The page a first-time visitor sees: what EditPDF does, and one way in. */
export function Landing() {
  const root = useScrollReveal();

  return (
    <div ref={root} className="lp" id="top">
      <a className="lp-skip button-sm" href="#main">
        Skip to content
      </a>
      <Nav />

      <main id="main">
        <section className="lp-hero lp-container">
          <h1 className="lp-hero-title" data-reveal>
            {/* The space keeps the words apart on narrow screens, where the line break is switched off. */}
            Edit the text in a PDF <br />
            without uploading it
          </h1>
          <p className="lp-hero-lead title-2" data-reveal>
            EditPDF rewrites the words already on the page, and lets you sign, highlight and draw on it too.
            Everything runs in your browser, so your file never leaves your device.
          </p>
          <div className="lp-hero-actions" data-reveal>
            <StartLink />
            <p className="lp-hero-proof caption-2">
              Free and open source. No account, no watermark, no upload.{' '}
              <a href={REPOSITORY_URL}>Read the code on GitHub</a>
            </p>
            <div className="lp-hero-badges">
              <ProductHuntLink />
              <VisitCount />
            </div>
          </div>
          <figure className="lp-shot" data-reveal>
            <img
              src={editorScreenshot}
              width={2400}
              height={1500}
              alt="The EditPDF editor with an invoice open. The payment date is being retyped in place, with an arrow drawn to it. A sentence is highlighted, the total is ringed in red, and the invoice is signed."
            />
          </figure>
        </section>

        <TaglineReveal lines={TAGLINE} />

        <section id="what-it-does" className="lp-section lp-container" aria-labelledby="features-title">
          <div className="lp-section-head" data-reveal>
            <h2 id="features-title" className="lp-section-title">
              Fix it, sign it, mark it up
            </h2>
            <p className="lp-section-lead body-3">
              Most PDF jobs are small ones. These are the tools EditPDF has for them today.
            </p>
          </div>
          <ul className="lp-features">
            {FEATURES.map((feature, index) => {
              const Icon = FEATURE_ICONS[index];
              return (
                <li key={feature.title} className="lp-feature" data-reveal>
                  <span className="lp-feature-icon" aria-hidden="true">
                    <Icon size={20} />
                  </span>
                  <h3 className="title-3">{feature.title}</h3>
                  <p className="body-6">{feature.detail}</p>
                </li>
              );
            })}
          </ul>
        </section>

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
              Open, edit, download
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
                can check that it is never uploaded. The site only counts how many times it is opened, with no cookies
                and no record of who you are.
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
          <Questions questions={QUESTIONS} />
        </section>

        <section className="lp-section lp-container lp-final" aria-labelledby="final-title" data-reveal>
          <h2 id="final-title" className="lp-section-title">
            Got a PDF with one thing wrong?
          </h2>
          <StartLink />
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
