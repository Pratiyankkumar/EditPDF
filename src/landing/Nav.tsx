import { useEffect, useState } from 'react';
import { Logo } from '../components/Logo.tsx';
import { EDITOR_URL } from '../links.ts';
import { REPOSITORY_URL } from './content.ts';

const LINKS = [
  { label: 'What it does', href: '#what-it-does' },
  { label: 'How it works', href: '#how-it-works' },
  { label: 'Questions', href: '#questions' },
  { label: 'GitHub', href: REPOSITORY_URL },
];

/** The bar floating at the top of the page, with a full-height menu on narrow screens. */
export function Nav() {
  const [menuOpen, setMenuOpen] = useState(false);

  // While the menu covers the page, the page behind it does not scroll and Esc closes the menu.
  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <header>
      <div className="lp-nav-shell">
        <nav className="lp-nav" aria-label="Main">
          <a className="lp-nav-brand title-3" href="#top" aria-current="page">
            <Logo />
            EditPDF
          </a>
          <ul className="lp-nav-links">
            {LINKS.map((link) => (
              <li key={link.href}>
                <a className="lp-nav-link title-4" href={link.href}>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
          <a className="lp-button is-primary button-sm" href={EDITOR_URL}>
            Edit a PDF
          </a>
          <button
            type="button"
            className={menuOpen ? 'lp-nav-toggle is-open' : 'lp-nav-toggle'}
            aria-expanded={menuOpen}
            aria-controls="lp-menu"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span className="lp-nav-toggle-line" />
            <span className="lp-nav-toggle-line" />
          </button>
        </nav>
      </div>

      <div id="lp-menu" className={menuOpen ? 'lp-menu is-open' : 'lp-menu'} inert={!menuOpen}>
        <ul className="lp-menu-links">
          {LINKS.map((link, index) => (
            <li key={link.href} style={{ transitionDelay: menuOpen ? `${index * 60}ms` : '0ms' }}>
              <a className="lp-menu-link title-1" href={link.href} onClick={() => setMenuOpen(false)}>
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </header>
  );
}
