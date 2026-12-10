import { PlusIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import type { Question } from './content.ts';

interface Props {
  questions: Question[];
}

/** The questions, one open at a time. An answer slides open when asked for and shut when left. */
export function Questions({ questions }: Props) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <div className="lp-questions" data-reveal>
      {questions.map((item, index) => {
        const open = openIndex === index;
        return (
          <div key={item.question} className={open ? 'lp-question is-open' : 'lp-question'}>
            <h3>
              <button
                type="button"
                id={`question-${index}`}
                className="lp-question-toggle title-3"
                aria-expanded={open}
                aria-controls={`answer-${index}`}
                onClick={() => setOpenIndex(open ? null : index)}
              >
                {item.question}
                <PlusIcon size={16} weight="bold" aria-hidden="true" className="lp-question-icon" />
              </button>
            </h3>
            {/* A closed answer stays in the page so it can slide, but is out of reach of the keyboard and screen readers. */}
            <div
              id={`answer-${index}`}
              className="lp-answer"
              role="region"
              aria-labelledby={`question-${index}`}
              inert={!open}
            >
              <div className="lp-answer-clip">
                <p className="body-3">
                  {item.answer}
                  {item.link && (
                    <>
                      {' '}
                      <a href={item.link.href}>{item.link.label}</a>
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
