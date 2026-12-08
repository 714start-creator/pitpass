// Admin: numbers, partner applications and editing, members, help requests, visits, messages.
import { useState, type FormEvent } from 'react';
import { Link, useApp } from '../lib/app';
import { api } from '../lib/api';
import { errorText, type Lang } from '../lib/i18n';
import { PLANS, type Partner } from '../lib/types';
import { Button, catKey, dateText, dateTimeText, ErrorBox, Field, kindKey, Loading, money, Notice, PLAN_KEY, RequireAuth, useData } from '../lib/ui';

const A = {
  en: {
    overview: 'Overview', partners: 'Partners', members: 'Members', requests: 'Help requests', visits: 'Visits', messages: 'Messages',
    mrr: 'Monthly revenue', active: 'Active members', pastDue: 'Payment failed', users: 'Accounts', partnersActive: 'Active partners', pending: 'Applications waiting',
    visits30: 'Visits, 30 days', saved30: 'Members saved, 30 days', newRequests: 'New help requests', all: 'All', status: 'Status',
    st_pending: 'Application', st_active: 'Active', st_paused: 'Paused', st_rejected: 'Rejected', approve: 'Approve and publish', pause: 'Pause', reject: 'Reject', publish: 'Publish',
    edit: 'Edit', save: 'Save', close: 'Close', addPartner: 'Add partner', name: 'Name', category: 'Category', city: 'City', address: 'Address', phone: 'Phone', email: 'Email', website: 'Website',
    description: 'Description', languages: 'Languages (en,uk,ru,fr)', terms: 'Conditions', staff: 'Staff phones (can check cards)', addStaff: 'Add', remove: 'remove', contact: 'Applicant', message: 'Message',
    search: 'Search: name, phone, member no., email', block: 'Block', unblock: 'Unblock', blocked: 'blocked', plan: 'Plan', paidUntil: 'Paid until', saved: 'Saved',
    st_new: 'New', st_in_progress: 'In progress', st_done: 'Done', st_cancelled: 'Cancelled', where: 'Where', note: 'Our note', assign: 'Partner', none: '—', empty: 'Nothing here.',
    created: 'Partner added', stripe: 'Stripe dashboard', test: 'Test mode: payments simulated', member: 'Member', noAccess: 'Admins only.',
  },
  ru: {
    overview: 'Сводка', partners: 'Партнёры', members: 'Участники', requests: 'Заявки о помощи', visits: 'Визиты', messages: 'Сообщения',
    mrr: 'Выручка в месяц', active: 'Активные участники', pastDue: 'Платёж не прошёл', users: 'Аккаунтов', partnersActive: 'Активных партнёров', pending: 'Заявок ждёт',
    visits30: 'Визитов за 30 дней', saved30: 'Экономия участников за 30 дней', newRequests: 'Новых заявок о помощи', all: 'Все', status: 'Статус',
    st_pending: 'Заявка', st_active: 'Активен', st_paused: 'Приостановлен', st_rejected: 'Отклонён', approve: 'Одобрить и опубликовать', pause: 'Приостановить', reject: 'Отклонить', publish: 'Опубликовать',
    edit: 'Изменить', save: 'Сохранить', close: 'Закрыть', addPartner: 'Добавить партнёра', name: 'Название', category: 'Категория', city: 'Город', address: 'Адрес', phone: 'Телефон', email: 'Email', website: 'Сайт',
    description: 'Описание', languages: 'Языки (en,uk,ru,fr)', terms: 'Условия', staff: 'Телефоны сотрудников (проверяют карты)', addStaff: 'Добавить', remove: 'убрать', contact: 'Заявитель', message: 'Сообщение',
    search: 'Поиск: имя, телефон, номер участника, email', block: 'Заблокировать', unblock: 'Разблокировать', blocked: 'заблокирован', plan: 'Тариф', paidUntil: 'Оплачено до', saved: 'Сэкономил',
    st_new: 'Новая', st_in_progress: 'В работе', st_done: 'Выполнена', st_cancelled: 'Отменена', where: 'Где', note: 'Наша заметка', assign: 'Партнёр', none: '—', empty: 'Пусто.',
    created: 'Партнёр добавлен', stripe: 'Кабинет Stripe', test: 'Тестовый режим: оплата симулируется', member: 'Участник', noAccess: 'Только для администраторов.',
  },
};
type AK = keyof typeof A.en;
const useA = () => {
  const { lang } = useApp();
  const d = (lang === 'ru' || lang === 'uk' ? A.ru : A.en) as Record<AK, string>;
  return (k: AK) => d[k];
};

const TABS = ['overview', 'partners', 'members', 'requests', 'visits', 'messages'] as const;

export function Admin({ tab }: { tab: string }) {
  return <RequireAuth><AdminInner tab={tab} /></RequireAuth>;
}

function AdminInner({ tab }: { tab: string }) {
  const { me, t } = useApp();
  const a = useA();
  if (!me!.isAdmin) return <Notice tone="warn">{a('noAccess')}</Notice>;
  const current = (TABS as readonly string[]).includes(tab) ? tab : 'overview';
  return (
    <div className="page admin">
      <h1>{t('navAdmin')}</h1>
      <nav className="tabs" aria-label="Admin">
        {TABS.map((x) => <Link key={x} to={x === 'overview' ? '/admin' : `/admin/${x}`} className={x === current ? 'on' : ''}>{a(x)}</Link>)}
      </nav>
      {current === 'overview' ? <Overview /> : current === 'partners' ? <Partners /> : current === 'members' ? <Members /> : current === 'requests' ? <Requests /> : current === 'visits' ? <Visits /> : <Messages />}
    </div>
  );
}

function Overview() {
  const a = useA();
  const { lang, site } = useApp();
  const { data, error } = useData(() => api.get<any>('/v1/admin/stats'), []);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const tiles: [string, string | number, string?][] = [
    [a('mrr'), money(data.mrrCents, lang)],
    [a('active'), data.members.basic + data.members.standard + data.members.premium, PLANS.map((p) => `${p[0]!.toUpperCase()}${p.slice(1)} ${data.members[p]}`).join(' · ')],
    [a('pastDue'), data.pastDue],
    [a('users'), data.users],
    [a('partnersActive'), data.partners],
    [a('pending'), data.pending],
    [a('visits30'), data.visits30],
    [a('saved30'), money(data.saved30, lang)],
    [a('newRequests'), data.newRequests],
  ];
  return (
    <>
      {site.testMode ? <Notice tone="warn">{a('test')}</Notice> : null}
      <div className="stat-grid">
        {tiles.map(([label, v, sub]) => <div key={label} className="card stat"><span className="muted small">{label}</span><strong>{v}</strong>{sub ? <span className="small muted">{sub}</span> : null}</div>)}
      </div>
    </>
  );
}

type AdminPartner = Partner & { email: string | null; status: string; contactName: string | null; contactPhone: string | null; message: string | null; createdAt: string; staff: string[]; visits: number };

function Partners() {
  const a = useA();
  const [status, setStatus] = useState('');
  const [adding, setAdding] = useState(false);
  const { data, error, reload } = useData(() => api.get<AdminPartner[]>(`/v1/admin/partners${status ? `?status=${status}` : ''}`), [status]);
  return (
    <>
      <div className="row gap wrap">
        {['', 'pending', 'active', 'paused', 'rejected'].map((s) => (
          <button key={s} className={`chip ${status === s ? 'on' : ''}`} onClick={() => setStatus(s)}>{s ? a(`st_${s}` as AK) : a('all')}</button>
        ))}
        <Button small kind="primary" onClick={() => setAdding(!adding)}>{a('addPartner')}</Button>
      </div>
      {adding ? <PartnerEditor onDone={() => { setAdding(false); reload(); }} /> : null}
      {error ? <ErrorBox error={error} /> : !data ? <Loading /> : !data.length ? <p className="muted">{a('empty')}</p> : (
        <div className="stack">
          {data.map((p) => <AdminPartnerRow key={p.id} p={p} reload={reload} />)}
        </div>
      )}
    </>
  );
}

function AdminPartnerRow({ p, reload }: { p: AdminPartner; reload: () => void }) {
  const a = useA();
  const { t, lang } = useApp();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const setStatus = async (status: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/v1/admin/partners/${p.id}`, { status });
      reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={`card admin-partner ${p.status}`}>
      <div className="row between wrap gap">
        <div>
          <strong>{p.name}</strong> {p.demo ? <span className="tag">demo</span> : null} <span className={`tag st-${p.status}`}>{a(`st_${p.status}` as AK)}</span>
          <div className="small muted">{t(catKey(p.category))} · {p.city} · {PLANS.map((x) => `${p.discounts[x]}%`).join(' / ')} · {p.visits} {a('visits').toLowerCase()}</div>
          {p.contactName || p.contactPhone ? <div className="small">{a('contact')}: {p.contactName} {p.contactPhone} {p.email}</div> : null}
          {p.message ? <div className="small muted">“{p.message}”</div> : null}
          <div className="small muted">{dateText(p.createdAt, lang)}</div>
        </div>
        <div className="row gap wrap">
          {p.status === 'pending' ? <Button small kind="primary" busy={busy} onClick={() => setStatus('active')}>{a('approve')}</Button> : null}
          {p.status === 'active' ? <Button small busy={busy} onClick={() => setStatus('paused')}>{a('pause')}</Button> : null}
          {p.status === 'paused' || p.status === 'rejected' ? <Button small busy={busy} onClick={() => setStatus('active')}>{a('publish')}</Button> : null}
          {p.status === 'pending' ? <Button small kind="ghost" busy={busy} onClick={() => setStatus('rejected')}>{a('reject')}</Button> : null}
          <Button small kind="ghost" onClick={() => setOpen(!open)}>{open ? a('close') : a('edit')}</Button>
        </div>
      </div>
      {error ? <ErrorBox error={error} /> : null}
      {open ? (
        <>
          <PartnerEditor p={p} onDone={() => { setOpen(false); reload(); }} />
          <Staff p={p} reload={reload} />
        </>
      ) : null}
    </section>
  );
}

function PartnerEditor({ p, onDone }: { p?: AdminPartner; onDone: () => void }) {
  const a = useA();
  const { t, site, lang, toast } = useApp();
  const [f, setF] = useState({
    name: p?.name ?? '', category: p?.category ?? 'repair', city: p?.city ?? 'Edmonton', address: p?.address ?? '', phone: p?.phone ?? '', email: p?.email ?? '',
    website: p?.website ?? '', description: p?.description ?? '', languages: (p?.languages ?? ['en']).join(','), terms: p?.terms ?? '',
    discountBasic: String(p?.discounts.basic ?? 10), discountStandard: String(p?.discounts.standard ?? 15), discountPremium: String(p?.discounts.premium ?? 25),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      ...f,
      address: f.address || null, phone: f.phone || null, email: f.email || null, website: f.website || null, description: f.description || null, terms: f.terms || null,
      languages: f.languages.split(/[,\s]+/).map((x) => x.trim()).filter((x) => ['en', 'uk', 'ru', 'fr'].includes(x)),
      discountBasic: Number(f.discountBasic), discountStandard: Number(f.discountStandard), discountPremium: Number(f.discountPremium),
    };
    try {
      if (p) await api.patch(`/v1/admin/partners/${p.id}`, body);
      else {
        await api.post('/v1/admin/partners', body);
        toast(a('created'));
      }
      onDone();
    } catch (err) {
      setError(errorText(lang as Lang, err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="form editor" onSubmit={save}>
      <div className="grid3">
        <Field label={a('name')} htmlFor={`e-name-${p?.id}`}><input id={`e-name-${p?.id}`} value={f.name} onChange={set('name')} required /></Field>
        <Field label={a('category')} htmlFor={`e-cat-${p?.id}`}>
          <select id={`e-cat-${p?.id}`} value={f.category} onChange={set('category')}>{site.categories.map((c) => <option key={c} value={c}>{t(catKey(c))}</option>)}</select>
        </Field>
        <Field label={a('city')} htmlFor={`e-city-${p?.id}`}><input id={`e-city-${p?.id}`} value={f.city} onChange={set('city')} required /></Field>
        <Field label={a('address')} htmlFor={`e-addr-${p?.id}`}><input id={`e-addr-${p?.id}`} value={f.address} onChange={set('address')} /></Field>
        <Field label={a('phone')} htmlFor={`e-ph-${p?.id}`}><input id={`e-ph-${p?.id}`} value={f.phone} onChange={set('phone')} /></Field>
        <Field label={a('email')} htmlFor={`e-em-${p?.id}`}><input id={`e-em-${p?.id}`} value={f.email} onChange={set('email')} /></Field>
        <Field label={a('website')} htmlFor={`e-web-${p?.id}`}><input id={`e-web-${p?.id}`} value={f.website} onChange={set('website')} /></Field>
        <Field label={a('languages')} htmlFor={`e-lang-${p?.id}`}><input id={`e-lang-${p?.id}`} value={f.languages} onChange={set('languages')} /></Field>
        {PLANS.map((pl) => {
          const k = (`discount${pl[0]!.toUpperCase()}${pl.slice(1)}`) as 'discountBasic';
          return <Field key={pl} label={`${t(PLAN_KEY[pl])} %`} htmlFor={`e-${pl}-${p?.id}`}><input id={`e-${pl}-${p?.id}`} type="number" min={0} max={100} value={f[k]} onChange={set(k)} /></Field>;
        })}
      </div>
      <Field label={a('description')} htmlFor={`e-desc-${p?.id}`}><textarea id={`e-desc-${p?.id}`} rows={2} value={f.description} onChange={set('description')} /></Field>
      <Field label={a('terms')} htmlFor={`e-terms-${p?.id}`}><input id={`e-terms-${p?.id}`} value={f.terms} onChange={set('terms')} /></Field>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Button type="submit" kind="primary" busy={busy}>{a('save')}</Button>
    </form>
  );
}

function Staff({ p, reload }: { p: AdminPartner; reload: () => void }) {
  const a = useA();
  const { lang } = useApp();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.post(`/v1/admin/partners/${p.id}/staff`, { phone });
      setPhone('');
      reload();
    } catch (err) {
      setError(errorText(lang, err));
    }
  };
  return (
    <div className="staff">
      <strong className="small">{a('staff')}</strong>
      <ul className="small">
        {p.staff.map((s) => <li key={s}>{s} <button className="linklike danger" onClick={() => api.post(`/v1/admin/partners/${p.id}/staff/remove`, { phone: s }).then(reload)}>{a('remove')}</button></li>)}
      </ul>
      <form className="row gap" onSubmit={add}>
        <input aria-label={a('phone')} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(780) 555-0123" />
        <Button type="submit" small>{a('addStaff')}</Button>
      </form>
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </div>
  );
}

function Members() {
  const a = useA();
  const { lang, t } = useApp();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const { data, error, reload } = useData(() => api.get<any[]>(`/v1/admin/members${query ? `?q=${encodeURIComponent(query)}` : ''}`), [query]);
  return (
    <>
      <form className="row gap" onSubmit={(e) => { e.preventDefault(); setQuery(q); }}>
        <input aria-label={a('search')} placeholder={a('search')} value={q} onChange={(e) => setQ(e.target.value)} className="grow" />
        <Button type="submit">{t('ppCheck')}</Button>
      </form>
      {error ? <ErrorBox error={error} /> : !data ? <Loading /> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>#</th><th>{a('name')}</th><th>{a('phone')}</th><th>{a('plan')}</th><th>{a('paidUntil')}</th><th>{a('visits')}</th><th>{a('saved')}</th><th /></tr></thead>
            <tbody>
              {data.map((m) => (
                <tr key={m.id} className={m.blocked ? 'muted' : ''}>
                  <td className="mono">{m.memberNo}</td>
                  <td>{m.name ?? '—'}<div className="small muted">{m.email} {m.city}</div></td>
                  <td>{m.phone}</td>
                  <td>{m.plan ? `${t(PLAN_KEY[m.plan as 'basic'])} · ${m.status}${m.cancelAtPeriodEnd ? ' ↓' : ''}` : '—'}</td>
                  <td>{dateText(m.paidUntil, lang)}</td>
                  <td>{m.visits}</td>
                  <td>{money(m.savedCents, lang)}</td>
                  <td><button className="linklike" onClick={() => api.post(`/v1/admin/members/${m.id}/block`, { blocked: !m.blocked }).then(reload)}>{m.blocked ? a('unblock') : a('block')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Requests() {
  const a = useA();
  const { lang, t } = useApp();
  const [status, setStatus] = useState('new');
  const { data, error, reload } = useData(() => api.get<any[]>(`/v1/admin/requests${status ? `?status=${status}` : ''}`), [status]);
  const partners = useData(() => api.get<AdminPartner[]>('/v1/admin/partners?status=active'), []);
  const update = (id: string, body: object) => api.patch(`/v1/admin/requests/${id}`, body).then(reload);
  return (
    <>
      <div className="row gap wrap">
        {['new', 'in_progress', 'done', 'cancelled', ''].map((s) => <button key={s} className={`chip ${status === s ? 'on' : ''}`} onClick={() => setStatus(s)}>{s ? a(`st_${s}` as AK) : a('all')}</button>)}
      </div>
      {error ? <ErrorBox error={error} /> : !data ? <Loading /> : !data.length ? <p className="muted">{a('empty')}</p> : (
        <div className="stack">
          {data.map((r) => (
            <section key={r.id} className="card">
              <div className="row between wrap gap">
                <div>
                  <strong>{t(kindKey(r.kind))}</strong> · {r.name} · <a href={`tel:${r.phone}`}>{r.phone}</a>
                  {r.memberPlan ? <span className="tag">{a('member')} {r.memberNo} · {t(PLAN_KEY[r.memberPlan as 'basic'])}</span> : null}
                  <div className="small">{a('where')}: {r.location ?? '—'}</div>
                  {r.note ? <div className="small muted">{r.note}</div> : null}
                  <div className="small muted">{dateTimeText(r.createdAt, lang)}</div>
                </div>
                <div className="stack tight">
                  <select aria-label={a('status')} value={r.status} onChange={(e) => update(r.id, { status: e.target.value })}>
                    {['new', 'in_progress', 'done', 'cancelled'].map((s) => <option key={s} value={s}>{a(`st_${s}` as AK)}</option>)}
                  </select>
                  <select aria-label={a('assign')} value={r.partnerId ?? ''} onChange={(e) => update(r.id, { partnerId: e.target.value || null })}>
                    <option value="">{a('assign')}: {a('none')}</option>
                    {(partners.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <input aria-label={a('note')} placeholder={a('note')} defaultValue={r.adminNote ?? ''} onBlur={(e) => e.target.value !== (r.adminNote ?? '') && update(r.id, { adminNote: e.target.value || null })} />
                </div>
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function Visits() {
  const a = useA();
  const { lang, t } = useApp();
  const { data, error } = useData(() => api.get<any[]>('/v1/admin/visits'), []);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  if (!data.length) return <p className="muted">{a('empty')}</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>{t('colDate')}</th><th>{t('colPartner')}</th><th>{t('colMember')}</th><th>{t('colWork')}</th><th className="num">{t('colBefore')}</th><th className="num">{t('colDiscount')}</th><th className="num">{t('colToPay')}</th></tr>
        </thead>
        <tbody>
          {data.map((v) => (
            <tr key={v.id}>
              <td>{dateTimeText(v.at, lang)}</td><td>{v.partner}</td>
              <td><span className="mono">{v.memberNo}</span> {v.member}<div className="small muted">{t(PLAN_KEY[v.plan as 'basic'])}</div></td>
              <td>{v.note ?? '—'}</td>
              <td className="num">{money(v.amountCents, lang)}</td>
              <td className="num">−{v.discount}%{v.savedCents ? <div className="small muted">−{money(v.savedCents, lang)}</div> : null}</td>
              <td className="num"><strong>{money(v.paidCents, lang)}</strong></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Messages() {
  const a = useA();
  const { lang } = useApp();
  const { data, error } = useData(() => api.get<any[]>('/v1/admin/messages'), []);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  if (!data.length) return <p className="muted">{a('empty')}</p>;
  return (
    <div className="stack">
      {data.map((m) => (
        <section key={m.id} className="card">
          <strong>{m.name}</strong> · {m.contact} <span className="small muted">{dateTimeText(m.createdAt, lang)}</span>
          <p className="pre">{m.message}</p>
        </section>
      ))}
    </div>
  );
}
