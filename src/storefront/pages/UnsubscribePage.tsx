import React from 'react';
import { Link, useSearchParams } from 'react-router';
import { paths } from '../../lib/routes';
import { useDocumentMeta } from '../hooks/useMotion';
import { BACKDROPS } from '../lib/backdrops.generated';
import { SoftPhoto } from '../components/Board';
import { MatchAvatar } from '../components/ui';

/**
 * /unsubscribe. The server acts on the signed link (?t=) and redirects here with ?status=, so the
 * token does not stay in the address bar.
 */
export const UnsubscribePage: React.FC = () => {
  const status = useSearchParams()[0].get('status');
  const done = status === 'done';
  useDocumentMeta(done ? "You're unsubscribed" : 'Unsubscribe', 'Newsletter preferences.');
  return (
    <section className="b-room" aria-labelledby="h-unsub">
      <SoftPhoto image={BACKDROPS.bRosewood} mask="bot" />
      <div className="b-w" style={{ minHeight: '78vh', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '170px 0 110px', gap: 18 }}>
        <MatchAvatar size={72} />
        <p className="b-micro">Letters from the studio</p>
        <h1 className="b-h1" id="h-unsub">
          {done ? <>You're <span className="b-script">unsubscribed</span></> : <>We couldn't <span className="b-script">unsubscribe you</span></>}
        </h1>
        <p className="b-lede">
          {done
            ? "We won't send you any more newsletters. Emails about your orders will still reach you."
            : status === 'error'
              ? 'Something went wrong on our side. Please open the link in your email again in a few minutes.'
              : 'This link is incomplete or no longer works. Use the unsubscribe link in our latest email, or write to us and we will do it for you.'}
        </p>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', justifyContent: 'center', marginTop: 14 }}>
          <Link to={paths.home()} className="b-btn pri">Back to home</Link>
          {!done && <Link to={`${paths.support()}#contact`} className="b-btn out">Contact us</Link>}
        </div>
      </div>
    </section>
  );
};
