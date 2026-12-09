// "Stop these offers" link from the upgrade emails. A button, not an automatic action:
// mail scanners open links on their own and must not switch the setting off.
import { useState } from 'react';
import { Link, useApp, useLocation } from '../lib/app';
import { api } from '../lib/api';
import { Button, Notice, PageHead } from '../lib/ui';

export function Unsubscribe() {
  const { t } = useApp();
  const { query } = useLocation();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'bad'>('idle');

  async function stop() {
    setState('busy');
    try {
      await api.post('/v1/unsubscribe', { u: query.get('u') ?? '', s: query.get('s') ?? '' });
      setState('done');
    } catch {
      setState('bad');
    }
  }

  return (
    <div className="page narrow">
      <PageHead title={t('unsubTitle')} />
      <div className="card stack">
        {state === 'done' ? <Notice tone="ok">{t('unsubDone')}</Notice>
          : state === 'bad' ? <Notice tone="bad">{t('unsubBad')}</Notice>
          : (
            <>
              <p>{t('unsubText')}</p>
              <Button kind="primary" busy={state === 'busy'} onClick={stop}>{t('unsubBtn')}</Button>
            </>
          )}
        {state === 'done' || state === 'bad' ? <p><Link to="/account">{t('navAccount')} →</Link></p> : null}
      </div>
    </div>
  );
}
