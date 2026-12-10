// Admin: numbers, partner applications and editing, members, help requests, visits, messages.
import { fromDrafts, LocationsEditor, LogoField, PartnerLogo, toDrafts, type LocDraft } from '../lib/partner-media';
import { Fragment, useState, type FormEvent } from 'react';
import { Link, useApp } from '../lib/app';
import { api } from '../lib/api';
import { errorText, type Lang } from '../lib/i18n';
import { type Partner } from '../lib/types';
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
    ownerPhone: 'Owner’s mobile (partner page sign-in)', ownerName: 'Owner’s name', publishNow: 'Publish in the catalog right away', pendingDiscounts: 'Discount cuts to approve',
    pendingCut: 'Asks to lower the discount', approveCut: 'Approve', rejectCut: 'Reject', history: 'History', noHistory: 'No changes yet.', byAdmin: 'admin', car: 'Car', editCar: 'Change car', guest: 'guest',
    st_applied: 'applied', st_approved: 'approved', st_waiting: 'waiting',
    bookings: 'Visit requests', date: 'Date', slots: 'Days', agreed: 'Agreed', bk_new: 'waiting', bk_confirmed: 'agreed', bk_declined: 'declined', bk_cancelled: 'cancelled',
    addMember: 'Add member', fullName: 'Full name', mobile: 'Mobile', lang: 'Language', noPlan: 'No membership', validUntil: 'Valid until',
    carOptional: 'Car (optional)', make: 'Make', model: 'Model', year: 'Year', engine: 'Engine', plate: 'Plate', memberAdded: 'Member added',
    profile: 'Profile', membership: 'Membership', viaStripe: 'Pays by card through Stripe. A plan change is made in Stripe: Stripe recalculates the price and charges or credits the member’s card.',
    manualHint: 'Set by hand (paid in person, a gift…): no card charges, valid until the date you choose.', applyPlan: 'Apply', endNow: 'End membership now',
    cancelStripe: 'Cancel at the end of the paid period', manualTag: 'by hand', confirmStripe: 'Change {name}’s plan to {plan} in Stripe? Their card may be charged the difference.',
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
    ownerPhone: 'Мобильный владельца (вход на страницу партнёра)', ownerName: 'Имя владельца', publishNow: 'Сразу опубликовать в каталоге', pendingDiscounts: 'Снижения скидок на одобрение',
    pendingCut: 'Просит снизить скидку', approveCut: 'Одобрить', rejectCut: 'Отклонить', history: 'История', noHistory: 'Изменений пока нет.', byAdmin: 'админ', car: 'Машина', editCar: 'Сменить машину', guest: 'гость',
    st_applied: 'применено', st_approved: 'одобрено', st_waiting: 'ждёт',
    bookings: 'Заявки на визит', date: 'Дата', slots: 'Дни', agreed: 'Согласовано', bk_new: 'ждёт', bk_confirmed: 'согласовано', bk_declined: 'отказ', bk_cancelled: 'отменена',
    addMember: 'Добавить участника', fullName: 'Имя и фамилия', mobile: 'Мобильный', lang: 'Язык', noPlan: 'Без членства', validUntil: 'Действует до',
    carOptional: 'Машина (необязательно)', make: 'Марка', model: 'Модель', year: 'Год', engine: 'Двигатель', plate: 'Номер', memberAdded: 'Участник добавлен',
    profile: 'Профиль', membership: 'Членство', viaStripe: 'Платит картой через Stripe. Тариф меняется в Stripe: он пересчитает цену и спишет разницу с карты участника или зачтёт её.',
    manualHint: 'Оформлено вручную (оплата на месте, подарок…): с карты ничего не списывается, действует до выбранной даты.', applyPlan: 'Применить', endNow: 'Прекратить членство сейчас',
    cancelStripe: 'Отменить в конце оплаченного периода', manualTag: 'вручную', confirmStripe: 'Сменить тариф {name} на {plan} в Stripe? С карты может списаться разница.',
  },
};
type AK = keyof typeof A.en;
const useA = () => {
  const { lang } = useApp();
  const d = (lang === 'ru' || lang === 'uk' ? A.ru : A.en) as Record<AK, string>;
  return (k: AK, v?: Record<string, string>) => (v ? d[k].replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '') : d[k]);
};
const LANGS = [['en', 'English'], ['uk', 'Українська'], ['ru', 'Русский'], ['fr', 'Français']] as const;
const plus = (days: number) => new Date(Date.now() + days * 86400_000).toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' });

const TABS = ['overview', 'partners', 'members', 'bookings', 'requests', 'visits', 'messages'] as const;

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
      {current === 'overview' ? <Overview /> : current === 'partners' ? <Partners /> : current === 'members' ? <Members /> : current === 'requests' ? <Requests /> : current === 'bookings' ? <Bookings /> : current === 'visits' ? <Visits /> : <Messages />}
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
    [a('active'), site.plans.reduce((n, p) => n + (data.members[p] ?? 0), 0), site.plans.map((p) => `${p[0]!.toUpperCase()}${p.slice(1)} ${data.members[p] ?? 0}`).join(' · ')],
    [a('pastDue'), data.pastDue],
    [a('users'), data.users],
    [a('partnersActive'), data.partners],
    [a('pending'), data.pending],
    [a('pendingDiscounts'), data.pendingDiscounts],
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

type AdminPartner = Partner & { pendingDiscounts: Partial<Record<'basic' | 'standard' | 'premium', number>> | null; email: string | null; status: string; contactName: string | null; contactPhone: string | null; message: string | null; createdAt: string; staff: string[]; visits: number };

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
  const { t, lang, site } = useApp();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [hist, setHist] = useState(false);
  const decide = async (approve: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/v1/admin/partners/${p.id}/pending`, { approve });
      reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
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
        <div className="row gap" style={{ alignItems: 'flex-start' }}>
        <PartnerLogo p={p} size={40} />
        <div>
          <strong>{p.name}</strong> {p.demo ? <span className="tag">demo</span> : null} <span className={`tag st-${p.status}`}>{a(`st_${p.status}` as AK)}</span>
          <div className="small muted">{t(catKey(p.category))} · {[...new Set(p.locations.map((l) => l.city))].join(', ')}{p.locations.length > 1 ? ` (${p.locations.length})` : ''} · {site.plans.map((x) => `${p.discounts[x]}%`).join(' / ')} · {p.visits} {a('visits').toLowerCase()}</div>
          {p.contactName || p.contactPhone ? <div className="small">{a('contact')}: {p.contactName} {p.contactPhone} {p.email}</div> : null}
          {p.message ? <div className="small muted">“{p.message}”</div> : null}
          <div className="small muted">{dateText(p.createdAt, lang)}</div>
        </div>
          {p.pendingDiscounts ? (
            <div className="notice warn small">
              {a('pendingCut')}: {site.plans.filter((pl) => p.pendingDiscounts![pl] !== undefined).map((pl) => `${t(PLAN_KEY[pl])} ${p.discounts[pl]}% → ${p.pendingDiscounts![pl]}%`).join(', ')}{' '}
              <Button small kind="primary" busy={busy} onClick={() => decide(true)}>{a('approveCut')}</Button>{' '}
              <Button small kind="ghost" busy={busy} onClick={() => decide(false)}>{a('rejectCut')}</Button>
            </div>
          ) : null}
        </div>
        <div className="row gap wrap">
          {p.status === 'pending' ? <Button small kind="primary" busy={busy} onClick={() => setStatus('active')}>{a('approve')}</Button> : null}
          {p.status === 'active' ? <Button small busy={busy} onClick={() => setStatus('paused')}>{a('pause')}</Button> : null}
          {p.status === 'paused' || p.status === 'rejected' ? <Button small busy={busy} onClick={() => setStatus('active')}>{a('publish')}</Button> : null}
          {p.status === 'pending' ? <Button small kind="ghost" busy={busy} onClick={() => setStatus('rejected')}>{a('reject')}</Button> : null}
          <Button small kind="ghost" onClick={() => setHist(!hist)}>{a('history')}</Button>
          <Button small kind="ghost" onClick={() => setOpen(!open)}>{open ? a('close') : a('edit')}</Button>
        </div>
      </div>
      {error ? <ErrorBox error={error} /> : null}
      {hist ? <History id={p.id} /> : null}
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
    discountBasic: String(p?.discounts.basic ?? 10), discountStandard: String(p?.discounts.standard ?? 15), discountPremium: String(p?.discounts.premium ?? 15),
    ownerPhone: '', ownerName: '',
  });
  const [publish, setPublish] = useState(true);
  const [locs, setLocs] = useState<LocDraft[]>(() => toDrafts(p));
  // a logo picked before the partner exists is sent right after it is created
  const [newLogo, setNewLogo] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { ownerPhone, ownerName, ...card } = f;
    const body = {
      ...card,
      ...(!p ? { ownerPhone: ownerPhone || undefined, ownerName: ownerName || undefined, publish } : {}),
      locations: fromDrafts(locs), city: locs[0]?.city ?? f.city, address: locs[0]?.address || null, phone: f.phone || null, email: f.email || null, website: f.website || null, description: f.description || null, terms: f.terms || null,
      languages: f.languages.split(/[,\s]+/).map((x) => x.trim()).filter((x) => ['en', 'uk', 'ru', 'fr'].includes(x)),
      discountBasic: Number(f.discountBasic), discountStandard: Number(f.discountStandard),
      // while Premium is hidden it follows Standard
      discountPremium: site.plans.includes('premium') ? Number(f.discountPremium) : Number(f.discountStandard),
    };
    try {
      if (p) await api.patch(`/v1/admin/partners/${p.id}`, body);
      else {
        const made = await api.post<{ id: string }>('/v1/admin/partners', body);
        if (newLogo) await api.upload(`/v1/admin/partners/${made.id}/logo`, newLogo).catch(() => undefined);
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
        <Field label={a('phone')} htmlFor={`e-ph-${p?.id}`}><input id={`e-ph-${p?.id}`} value={f.phone} onChange={set('phone')} /></Field>
        <Field label={a('email')} htmlFor={`e-em-${p?.id}`}><input id={`e-em-${p?.id}`} value={f.email} onChange={set('email')} /></Field>
        <Field label={a('website')} htmlFor={`e-web-${p?.id}`}><input id={`e-web-${p?.id}`} value={f.website} onChange={set('website')} /></Field>
        <Field label={a('languages')} htmlFor={`e-lang-${p?.id}`}><input id={`e-lang-${p?.id}`} value={f.languages} onChange={set('languages')} /></Field>
        {site.plans.map((pl) => {
          const k = (`discount${pl[0]!.toUpperCase()}${pl.slice(1)}`) as 'discountBasic';
          return <Field key={pl} label={`${t(PLAN_KEY[pl])} %`} htmlFor={`e-${pl}-${p?.id}`}><input id={`e-${pl}-${p?.id}`} type="number" min={0} max={100} value={f[k]} onChange={set(k)} /></Field>;
        })}
      </div>
      <LocationsEditor value={locs} onChange={setLocs} idPrefix={`e-loc-${p?.id ?? 'new'}`} />
      <LogoField
        current={p?.logo ?? null} name={f.name} category={f.category}
        upload={p ? async (b) => (await api.upload<{ logo: string | null }>(`/v1/admin/partners/${p.id}/logo`, b)).logo : undefined}
        remove={p ? async () => { await api.del(`/v1/admin/partners/${p.id}/logo`); } : undefined}
        onPick={setNewLogo}
      />
      <Field label={a('description')} htmlFor={`e-desc-${p?.id}`}><textarea id={`e-desc-${p?.id}`} rows={2} value={f.description} onChange={set('description')} /></Field>
      <Field label={a('terms')} htmlFor={`e-terms-${p?.id}`}><input id={`e-terms-${p?.id}`} value={f.terms} onChange={set('terms')} /></Field>
      {!p ? (
        <div className="grid2">
          <Field label={a('ownerPhone')} htmlFor="e-owner-phone"><input id="e-owner-phone" type="tel" value={f.ownerPhone} onChange={set('ownerPhone')} placeholder="(780) 555-0123" /></Field>
          <Field label={a('ownerName')} htmlFor="e-owner-name"><input id="e-owner-name" value={f.ownerName} onChange={set('ownerName')} /></Field>
        </div>
      ) : null}
      {!p ? <label className="check"><input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> <span>{a('publishNow')}</span></label> : null}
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

function History({ id }: { id: string }) {
  const a = useA();
  const { lang } = useApp();
  const { data, error } = useData(() => api.get<any[]>(`/v1/admin/partners/${id}/changes`), [id]);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  if (!data.length) return <p className="small muted">{a('noHistory')}</p>;
  return (
    <div className="table-wrap history">
      <table>
        <tbody>
          {data.map((h) => (
            <tr key={h.id}>
              <td className="small">{dateTimeText(h.at, lang)}</td>
              <td className="small">{h.byAdmin ? a('byAdmin') : `${h.name ?? ''} ${h.phone ?? ''}`}</td>
              <td className="small">{h.field}</td>
              <td className="small">{h.old ?? '—'} → <strong>{h.new ?? '—'}</strong></td>
              <td className="small"><span className={`tag st-${h.status}`}>{a((h.status === 'pending' ? 'st_waiting' : h.status === 'rejected' ? 'st_rejected' : `st_${h.status}`) as AK)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CarEdit({ m, reload }: { m: any; reload: () => void }) {
  const a = useA();
  const { lang } = useApp();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ make: m.carMake ?? '', model: m.carModel ?? '', year: String(m.carYear ?? ''), engine: m.carEngine ?? '', plate: m.carPlate ?? '' });
  const [error, setError] = useState<string | null>(null);
  if (!open) return <button className="linklike small" onClick={() => setOpen(true)}>{a('editCar')}</button>;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.patch(`/v1/admin/members/${m.id}/car`, { ...f, year: Number(f.year) });
      setOpen(false);
      reload();
    } catch (err) {
      setError(errorText(lang, err));
    }
  };
  return (
    <form className="car-edit" onSubmit={save}>
      {(['make', 'model', 'year', 'engine', 'plate'] as const).map((k) => <input key={k} aria-label={k} placeholder={k} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />)}
      <Button type="submit" small kind="primary">OK</Button>
      {error ? <div className="field-error">{error}</div> : null}
    </form>
  );
}

function MemberForm({ onDone }: { onDone: () => void }) {
  const a = useA();
  const { t, site, lang, toast } = useApp();
  const [f, setF] = useState({ phone: '', name: '', email: '', city: '', lang: 'en', make: '', model: '', year: '', engine: '', plate: '', plan: '', until: plus(30) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const car = f.make || f.model || f.plate ? { make: f.make, model: f.model, year: Number(f.year), engine: f.engine, plate: f.plate } : undefined;
    try {
      await api.post('/v1/admin/members', {
        phone: f.phone, name: f.name, email: f.email, city: f.city, lang: f.lang, car,
        ...(f.plan ? { plan: f.plan, until: f.until } : {}),
      });
      toast(a('memberAdded'));
      onDone();
    } catch (err) {
      setError(errorText(lang as Lang, err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="form editor card" onSubmit={save}>
      <div className="grid3">
        <Field label={a('mobile')} htmlFor="nm-phone"><input id="nm-phone" type="tel" required value={f.phone} onChange={set('phone')} placeholder="(780) 555-0123" /></Field>
        <Field label={a('fullName')} htmlFor="nm-name"><input id="nm-name" required value={f.name} onChange={set('name')} /></Field>
        <Field label={a('email')} htmlFor="nm-email"><input id="nm-email" type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label={a('city')} htmlFor="nm-city">
          <select id="nm-city" value={f.city} onChange={set('city')}><option value="">—</option>{site.cities.map((c) => <option key={c.slug} value={c.name}>{c.name}</option>)}</select>
        </Field>
        <Field label={a('lang')} htmlFor="nm-lang"><select id="nm-lang" value={f.lang} onChange={set('lang')}>{LANGS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Field>
      </div>
      <strong className="small">{a('carOptional')}</strong>
      <div className="grid3">
        {(['make', 'model', 'year', 'engine', 'plate'] as const).map((k) => (
          <Field key={k} label={a(k)} htmlFor={`nm-${k}`}><input id={`nm-${k}`} value={f[k]} onChange={set(k)} inputMode={k === 'year' ? 'numeric' : undefined} /></Field>
        ))}
      </div>
      <div className="grid3">
        <Field label={a('membership')} htmlFor="nm-plan">
          <select id="nm-plan" value={f.plan} onChange={set('plan')}><option value="">{a('noPlan')}</option>{site.plans.map((p) => <option key={p} value={p}>{t(PLAN_KEY[p])}</option>)}</select>
        </Field>
        {f.plan ? <Field label={a('validUntil')} htmlFor="nm-until"><input id="nm-until" type="date" required min={plus(1)} value={f.until} onChange={set('until')} /></Field> : null}
      </div>
      {f.plan ? <p className="small muted">{a('manualHint')}</p> : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div className="row gap">
        <Button type="submit" kind="primary" busy={busy}>{a('save')}</Button>
        <Button kind="ghost" onClick={onDone}>{a('close')}</Button>
      </div>
    </form>
  );
}

function MemberEditor({ m, onDone }: { m: any; onDone: () => void }) {
  const a = useA();
  const { t, site, lang, toast } = useApp();
  const [f, setF] = useState({ phone: m.phone ?? '', name: m.name ?? '', email: m.email ?? '', city: m.city ?? '', lang: m.lang ?? 'en' });
  const live = Boolean(m.plan) && ['active', 'trialing', 'past_due'].includes(m.status) && (!m.paidUntil || new Date(m.paidUntil).getTime() > Date.now());
  const viaStripe = live && !m.manual;
  const [plan, setPlan] = useState<string>(live ? m.plan : '');
  const [until, setUntil] = useState<string>(live && m.manual && m.paidUntil ? new Date(m.paidUntil).toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' }) : plus(30));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      toast(t('saved'));
      onDone();
    } catch (err) {
      setError(errorText(lang as Lang, err));
    } finally {
      setBusy(null);
    }
  }
  const saveProfile = (e: FormEvent) => {
    e.preventDefault();
    run('profile', () => api.patch(`/v1/admin/members/${m.id}`, f));
  };
  const applyPlan = () => {
    if (viaStripe && !confirm(a('confirmStripe', { name: m.name ?? m.memberNo, plan: t(PLAN_KEY[plan as 'basic']) }))) return;
    run('plan', () => api.post(`/v1/admin/members/${m.id}/plan`, viaStripe ? { plan } : { plan, until }));
  };
  return (
    <div className="editor">
      <form className="form" onSubmit={saveProfile}>
        <strong>{a('profile')}</strong>
        <div className="grid3">
          <Field label={a('mobile')} htmlFor={`me-phone-${m.id}`}><input id={`me-phone-${m.id}`} type="tel" value={f.phone} onChange={set('phone')} /></Field>
          <Field label={a('fullName')} htmlFor={`me-name-${m.id}`}><input id={`me-name-${m.id}`} value={f.name} onChange={set('name')} /></Field>
          <Field label={a('email')} htmlFor={`me-email-${m.id}`}><input id={`me-email-${m.id}`} type="email" value={f.email} onChange={set('email')} /></Field>
          <Field label={a('city')} htmlFor={`me-city-${m.id}`}>
            <select id={`me-city-${m.id}`} value={f.city} onChange={set('city')}><option value="">—</option>{site.cities.map((c) => <option key={c.slug} value={c.name}>{c.name}</option>)}</select>
          </Field>
          <Field label={a('lang')} htmlFor={`me-lang-${m.id}`}><select id={`me-lang-${m.id}`} value={f.lang} onChange={set('lang')}>{LANGS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Field>
        </div>
        <Button type="submit" kind="primary" small busy={busy === 'profile'}>{a('save')}</Button>
      </form>

      <div className="form" style={{ marginTop: 16 }}>
        <strong>{a('membership')}</strong>
        <p className="small muted">{viaStripe ? a('viaStripe') : a('manualHint')}</p>
        <div className="grid3">
          <Field label={a('plan')} htmlFor={`me-plan-${m.id}`}>
            <select id={`me-plan-${m.id}`} value={plan} onChange={(e) => setPlan(e.target.value)}>
              {!viaStripe ? <option value="">{a('noPlan')}</option> : null}
              {site.plans.map((p) => <option key={p} value={p}>{t(PLAN_KEY[p])}</option>)}
            </select>
          </Field>
          {!viaStripe && plan ? <Field label={a('validUntil')} htmlFor={`me-until-${m.id}`}><input id={`me-until-${m.id}`} type="date" min={plus(1)} value={until} onChange={(e) => setUntil(e.target.value)} /></Field> : null}
        </div>
        <div className="row gap wrap">
          {plan ? <Button small kind="primary" busy={busy === 'plan'} disabled={viaStripe && plan === m.plan} onClick={applyPlan}>{a('applyPlan')}</Button> : null}
          {viaStripe && !m.cancelAtPeriodEnd ? <Button small kind="ghost" busy={busy === 'end'} onClick={() => run('end', () => api.post(`/v1/admin/members/${m.id}/plan`, { plan: null }))}>{a('cancelStripe')}</Button> : null}
          {!viaStripe && live ? <Button small kind="danger" busy={busy === 'end'} onClick={() => run('end', () => api.post(`/v1/admin/members/${m.id}/plan`, { plan: null }))}>{a('endNow')}</Button> : null}
        </div>
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Button kind="ghost" small onClick={onDone}>{a('close')}</Button>
    </div>
  );
}

function Members() {
  const a = useA();
  const { lang, t } = useApp();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const { data, error, reload } = useData(() => api.get<any[]>(`/v1/admin/members${query ? `?q=${encodeURIComponent(query)}` : ''}`), [query]);
  return (
    <>
      <div className="row gap wrap">
        <form className="row gap grow" onSubmit={(e) => { e.preventDefault(); setQuery(q); }}>
          <input aria-label={a('search')} placeholder={a('search')} value={q} onChange={(e) => setQ(e.target.value)} className="grow" />
          <Button type="submit">{t('ppCheck')}</Button>
        </form>
        {!adding ? <Button kind="primary" onClick={() => setAdding(true)}>+ {a('addMember')}</Button> : null}
      </div>
      {adding ? <MemberForm onDone={() => { setAdding(false); reload(); }} /> : null}
      {error ? <ErrorBox error={error} /> : !data ? <Loading /> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>#</th><th>{a('fullName')}</th><th>{a('phone')}</th><th>{a('car')}</th><th>{a('plan')}</th><th>{a('paidUntil')}</th><th>{a('visits')}</th><th>{a('saved')}</th><th /></tr></thead>
            <tbody>
              {data.map((m) => (
                <Fragment key={m.id}>
                  <tr className={m.blocked ? 'muted' : ''}>
                    <td className="mono">{m.memberNo}</td>
                    <td>{m.name ?? '—'}<div className="small muted">{m.email} {m.city}</div></td>
                    <td>{m.phone}</td>
                    <td className="small">{m.carPlate ? `${m.carMake} ${m.carModel} ${m.carYear} · ${m.carEngine} · ${m.carPlate}` : '—'}<div><CarEdit m={m} reload={reload} /></div></td>
                    <td>{m.plan ? `${t(PLAN_KEY[m.plan as 'basic'])}${m.months > 1 ? ` · ${m.months}m${m.renewMonthly ? '→1m' : ''}` : ''} · ${m.status}${m.cancelAtPeriodEnd ? ' ↓' : ''}${m.manual ? ` · ${a('manualTag')}` : ''}` : '—'}</td>
                    <td>{dateText(m.paidUntil, lang)}</td>
                    <td>{m.visits}</td>
                    <td>{money(m.savedCents, lang)}</td>
                    <td className="nowrap">
                      <button className="linklike" onClick={() => setEditing(editing === m.id ? null : m.id)}>{a('edit')}</button>
                      {' · '}
                      <button className="linklike" onClick={() => api.post(`/v1/admin/members/${m.id}/block`, { blocked: !m.blocked }).then(reload)}>{m.blocked ? a('unblock') : a('block')}</button>
                    </td>
                  </tr>
                  {editing === m.id ? (
                    <tr><td colSpan={9}><MemberEditor m={m} onDone={() => { setEditing(null); reload(); }} /></td></tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Bookings() {
  const a = useA();
  const { lang } = useApp();
  const { data, error } = useData(() => api.get<any[]>('/v1/admin/bookings'), []);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  if (!data.length) return <p className="muted">{a('empty')}</p>;
  const loc = lang === 'en' ? 'en-CA' : lang;
  const slot = (s: any) => `${new Date(`${s.date}T12:00:00Z`).toLocaleDateString(loc, { day: 'numeric', month: 'short', timeZone: 'UTC' })} ${s.part === 'am' ? '☀' : '☾'}`;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>{a('date')}</th><th>{a('member')}</th><th>{a('partners')}</th><th>{a('slots')}</th><th>{a('lang')}</th><th>{a('status')}</th></tr></thead>
        <tbody>
          {data.map((b) => (
            <tr key={b.id}>
              <td className="small">{dateTimeText(b.createdAt, lang)}</td>
              <td>{b.name ?? '—'}<div className="small muted">{b.phone} · {b.memberNo}</div>{b.note ? <div className="small">“{b.note}”</div> : null}</td>
              <td>{b.partner}{b.location ? <div className="small muted">{b.location}</div> : null}</td>
              <td className="small">{b.slots.map((s: any, i: number) => <div key={i} className={b.chosen === i ? 'ok' : ''}>{slot(s)}{b.chosen === i ? ` ✓ ${a('agreed')}` : ''}</div>)}</td>
              <td>{b.lang}</td>
              <td><span className={`tag st-${b.status}`}>{a(`bk_${b.status}` as AK)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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
              <td>{dateTimeText(v.at, lang)}</td><td>{v.partner}{v.guest ? <div className="small muted">{a('guest')}: {v.guest}</div> : null}</td>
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
