import { Link, useApp } from '../lib/app';
import { PageHead } from '../lib/ui';

export function Faq() {
  const { t, list, site } = useApp();
  const items = list('faq');
  return (
    <div className="page narrow-page">
      <PageHead title={t('faqTitle')} />
      <div className="faq">
        {items.map(([q, a], i) => (
          <details key={q} open={i === 0}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
      <p className="muted">
        {t('contactLead')} <Link to="/contact">{t('navContact')} →</Link>
        {site.supportPhone ? <> · <a href={`tel:${site.supportPhone}`}>{site.supportPhone}</a></> : null}
      </p>
    </div>
  );
}
