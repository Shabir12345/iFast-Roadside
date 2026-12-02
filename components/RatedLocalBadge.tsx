import type React from 'react';
import { COMPANY_NAME } from '../constants';

// Our profile on RatedLocal (a GTA business directory). A branded badge link, not a
// keyword-anchor link: the alt text is our business name, which is what Google expects
// from review badges. The SVG is served by RatedLocal and shows the live rating.
// The same URL is listed in the index.html JSON-LD `sameAs`, so keep the two in sync.
export const RATEDLOCAL_URL = 'https://ratedlocal.ca/biz/ifast-roadside-assistance-scarborough';
const BADGE_SRC = 'https://ratedlocal.ca/badge/ifast-roadside-assistance-scarborough.svg';

const RatedLocalBadge: React.FC<{ className?: string; label?: string }> = ({ className = '', label = 'Also reviewed on' }) => (
  <div className={`flex flex-col items-center gap-2 ${className}`}>
    <span className="text-xs font-bold uppercase tracking-wider text-gray-400">{label}</span>
    <a
      href={RATEDLOCAL_URL}
      target="_blank"
      rel="noopener"
      title={`${COMPANY_NAME} reviews on RatedLocal`}
      className="inline-block rounded-xl hover:opacity-90 transition-opacity"
    >
      <img src={BADGE_SRC} alt={`${COMPANY_NAME} on RatedLocal`} width={220} height={60} loading="lazy" decoding="async" />
    </a>
  </div>
);

export default RatedLocalBadge;
