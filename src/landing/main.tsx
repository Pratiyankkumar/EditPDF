import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { countVisit } from '../visits.ts';
import { Landing } from './Landing.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Landing />
  </StrictMode>,
);

countVisit('/');
