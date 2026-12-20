import React from 'react';
import { useDocumentMeta } from '../hooks/useMotion';
import { paths } from '../../lib/routes';
import { Link } from 'react-router';
import { BACKDROPS } from '../lib/backdrops.generated';
import { SoftPhoto } from '../components/Board';
import { MatchAvatar } from '../components/ui';

export const NotFoundPage: React.FC = () => {
  useDocumentMeta('Page not found', 'This page could not be found.');
  return (
    <section className="b-room" aria-labelledby="h-404">
      <SoftPhoto image={BACKDROPS.bRosewood} mask="bot" />
      <div className="b-w" style={{ minHeight: '78vh', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '170px 0 110px', gap: 18 }}>
        <MatchAvatar size={72} />
        <p className="b-micro">Error 404</p>
        <h1 className="b-h1" id="h-404">
          This flame has <span className="b-script">gone out</span>
        </h1>
        <p className="b-lede">The page you're looking for doesn't exist or has moved.</p>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', justifyContent: 'center', marginTop: 14 }}>
          <Link to={paths.home()} className="b-btn pri">Back to home</Link>
          <Link to={paths.shop()} className="b-btn out">Shop all candles</Link>
        </div>
      </div>
    </section>
  );
};
