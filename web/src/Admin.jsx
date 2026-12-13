import { useEffect, useState } from 'preact/hooks';
import { api } from './api.js';
import { Icon, Field, ask } from './ui.jsx';
import { Users } from './Users.jsx';
import { Backups } from './Backups.jsx';
import { t, locale } from './i18n.js';

const TABS = [['users', 'Użytkownicy', 'users'], ['integrations', 'Integracje', 'globe'], ['backups', 'Kopie zapasowe', 'download'], ['settings', 'Ustawienia', 'settings'], ['audit', 'Dziennik zmian', 'history']];

function Audit() {
  const [rows, setRows] = useState([]);
  useEffect(() => { api.audit().then(setRows); }, []);
  const A = { create: 'dodano {e}', update: 'zmieniono {e}', delete: 'usunięto {e}', import: 'import {e}' };
  const E = { site: 'lokalizację', network: 'sieć', entry: 'wpis', user: 'użytkownika', role: 'rolę', tenant: 'tenanta', settings: 'ustawienia', token: 'token', backup: 'kopię' };
  return (
    <section class="card">
      <ul class="timeline">
        {rows.map((r) => (
          <li><i class={`dot ${r.action}`} /><span>{r.actor && <b>{r.actor} </b>}{t(A[r.action] ?? '{e}', { e: t(E[r.entity] ?? r.entity) })} <b>{r.label}</b></span><time>{r.ts}</time></li>
        ))}
        {!rows.length && <li class="muted">{t('Brak zdarzeń.')}</li>}
      </ul>
    </section>
  );
}

const bytes = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} kB`);

function GoogleLogin({ notify }) {
  const [c, setC] = useState(null);
  const [f, setF] = useState({ client_id: '', client_secret: '' });
  useEffect(() => { api.googleLoginConfig().then((r) => { setC(r); setF({ client_id: r.client_id, client_secret: '' }); }).catch((e) => notify(e.message, 'error')); }, []);
  if (!c) return null;
  const save = async (enabled) => {
    try { const r = await api.saveGoogleLogin({ ...f, enabled }); setC(r); setF({ client_id: r.client_id, client_secret: '' }); notify(enabled ? 'Logowanie przez Google włączone' : 'Zapisano'); }
    catch (e) { notify(e.message, 'error'); }
  };
  return (
    <section class="card">
      <h3>{t('Logowanie przez Google')}</h3>
      <p class="muted small-text">{t('Użytkownicy mogą się logować kontem Google. Nowe konta powstają bez uprawnień (rola None), tak jak przy zwykłej rejestracji, i podlegają przełącznikowi „Otwarta rejestracja”.')}</p>
      <div class="form-grid">
        <Field label="Client ID" span><input value={f.client_id} onInput={(e) => setF({ ...f, client_id: e.target.value })} placeholder="123…apps.googleusercontent.com" /></Field>
        <Field label="Client Secret" span hint={c.secret_set ? 'zapisany — wpisz nowy, by go zmienić' : ''}><input type="password" autocomplete="off" value={f.client_secret} placeholder={c.secret_set ? t('(zapisany)') : ''} onInput={(e) => setF({ ...f, client_secret: e.target.value })} /></Field>
      </div>
      <div class="form-actions">
        <button class="btn primary" onClick={() => save(true)}>{c.enabled ? t('Zapisz') : t('Zapisz i włącz')}</button>
        {c.enabled && <button class="btn ghost" onClick={() => save(false)}>{t('Wyłącz')}</button>}
      </div>
      <details class="setup-help">
        <summary>{t('Jak skonfigurować?')}</summary>
        <ol class="small-text muted">
          <li>{t('W Google Cloud Console utwórz Identyfikator klienta OAuth typu „Aplikacja internetowa” (może być ten sam projekt co dla Dysku, ale to inny klient).')}</li>
          <li>{t('Adres przekierowania:')} <span class="mono">{location.origin}/api/auth/google/callback</span> {t('(Google przyjmuje tylko https lub localhost).')}</li>
          <li>{t('Wpisz Client ID i Secret powyżej. Konto, którym już się logujesz hasłem, połączysz z Google w oknie „Zmiana hasła”.')}</li>
        </ol>
      </details>
    </section>
  );
}

const when = (iso) => new Date(iso).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' });

function SyncResult({ r, azure = false }) {
  return (
    <div class={`last-run ${r.ok ? 'ok' : 'bad'}`}>
      <div><b>{r.dry ? t('Podgląd (nic nie zapisano)') : r.ok ? t('Ostatnia synchronizacja') : t('Synchronizacja z błędami')}</b> · {when(r.at)}</div>
      {r.results.map((c) => (
        <div class="small-text">
          <b>{c.console}</b>: {c.errors.length && !c.sites ? '' : azure ? `${t('sieci')} +${c.networks.created} ~${c.networks.updated}, ${t('wpisy')} +${c.entries.created} ~${c.entries.updated}, ${t('pominięte')} ${c.entries.skipped}` : `${t('sieci')} +${c.networks.created} ~${c.networks.updated}, ${t('wpisy')} +${c.entries.created} ~${c.entries.updated}, ${t('z puli DHCP')} ${c.entries.pooled}, ${t('pominięte')} ${c.entries.skipped}, ${t('aliasy z UniFi')} ${c.aliases?.updated ?? 0}${c.aliases?.conflicts ? `, ${t('konflikty aliasów (wygrywa IPAM)')} ${c.aliases.conflicts}` : ''}`}
          {c.errors.map((e) => <div class="error-text">{t(e)}</div>)}
        </div>
      ))}
    </div>
  );
}

function Unifi({ tenants, notify }) {
  const [c, setC] = useState(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState('');
  const [res, setRes] = useState(null);
  const [diag, setDiag] = useState(null);
  const [push, setPush] = useState(null);   // result of a preview or a real push
  useEffect(() => { api.unifi().then((r) => { setC(r); setRes(r.last); }).catch((e) => notify(e.message, 'error')); }, []);
  if (!c) return null;
  const act = async (name, fn, done) => {
    setBusy(name);
    try { done(await fn()); } catch (e) { notify(e.message, 'error'); }
    setBusy('');
  };
  const saveKey = () => act('key', () => api.saveUnifi({ api_key: key }), (r) => { setC(r); setKey(''); notify('Klucz zapisany'); });
  const discover = () => act('discover', api.unifiDiscover, (r) => { setC(r); notify(t('Znaleziono konsol: {n}', { n: r.consoles.length })); });
  const patch = (changes, msg) => act('save', () => api.saveUnifi(changes), (r) => { setC(r); if (msg) notify(msg); });
  const toggle = (id, on) => patch({ consoles: c.consoles.map((x) => ({ id: x.id, enabled: x.id === id ? on : x.enabled })) });
  const sync = (dry) => act(dry ? 'dry' : 'sync', () => api.unifiSync(dry), (r) => { setRes(r); notify(dry ? 'Podgląd gotowy' : r.ok ? 'Synchronizacja zakończona' : 'Synchronizacja z błędami', r.ok ? 'ok' : 'error'); });
  const ready = c.key_set && c.tenant_id && c.consoles.some((x) => x.enabled);
  return (
    <section class="card span-2">
      <h3>UniFi (Site Manager)</h3>
      <p class="muted small-text">{t('Import z Twoich konsol UniFi (Cloud Gateway, UDM…) przez konto Ubiquiti: sieci z VLAN-ami i zakresem DHCP, urządzenia sieciowe i klienci o stałych adresach jako wpisy, klienci z puli DHCP jako „nowe urządzenia”. Adresy MAC z UniFi zasilają wykrywanie zmian MAC.')}</p>
      <div class="form-grid">
        <Field label="Klucz API Site Managera" span hint={c.key_set ? 'zapisany — wpisz nowy, by go zmienić (lista konsol zostanie wczytana ponownie)' : 'unifi.ui.com → API → Create API Key (klucz musi należeć do właściciela konsol)'}>
          <input type="password" autocomplete="off" value={key} placeholder={c.key_set ? t('(zapisany)') : ''} onInput={(e) => setKey(e.target.value)} /></Field>
      </div>
      <div class="form-actions">
        <button class="btn primary" disabled={!key || busy === 'key'} onClick={saveKey}>{t('Zapisz klucz')}</button>
        <button class="btn ghost" disabled={!c.key_set || busy === 'discover'} onClick={discover}>{busy === 'discover' ? t('Szukam…') : t('Pobierz listę konsol')}</button>
      </div>
      {c.consoles.length > 0 && (
        <div class="unifi-consoles">
          <h4>{t('Konsole do synchronizacji')}</h4>
          {c.consoles.map((x) => (
            <label class="toggle"><input type="checkbox" checked={x.enabled} onChange={(e) => toggle(x.id, e.target.checked)} /> <b>{x.name}</b> <span class="muted small-text mono">{x.ip}</span></label>
          ))}
          <div class="form-grid">
            <Field label="Tenant dla zaimportowanych lokalizacji" hint="Każda konsola trafi do osobnej lokalizacji o jej nazwie">
              <select value={c.tenant_id ?? ''} onChange={(e) => patch({ tenant_id: e.target.value ? Number(e.target.value) : null })}>
                <option value="">{t('— wybierz —')}</option>
                {tenants.map((t) => <option value={t.id}>{t.name}</option>)}
              </select></Field>
          </div>
          <label class="toggle"><input type="checkbox" checked={c.import_dhcp} onChange={(e) => patch({ import_dhcp: e.target.checked })} /> {t('Klienci z puli DHCP też jako wpisy (domyślnie trafiają do „nowych urządzeń”)')}</label>
          <label class="toggle"><input type="checkbox" checked={c.push_aliases} disabled={!c.write_verified} onChange={(e) => patch({ push_aliases: e.target.checked })} /> {t('Wysyłaj aliasy z IPAM do UniFi automatycznie (zaraz po zapisie i przy każdej synchronizacji)')}{!c.write_verified && <span class="muted small-text"> — {t('dostępne po pierwszym udanym ręcznym wysłaniu')}</span>}</label>
          <label class="toggle"><input type="checkbox" checked={c.auto_sync} onChange={(e) => patch({ auto_sync: e.target.checked })} /> {t('Synchronizuj automatycznie co godzinę')}</label>
          <div class="form-actions">
            <button class="btn ghost" disabled={!ready || !!busy} onClick={() => act('diag', api.unifiDiagnose, setDiag)} title={t('Tylko odczyt — sprawdza, czy klucz dosięga klasycznego API, gdzie UniFi trzyma aliasy klientów')}>{busy === 'diag' ? t('Sprawdzam…') : t('Sprawdź zapis do UniFi')}</button>
            <button class="btn ghost" disabled={!ready || !!busy} onClick={() => act('pushdry', () => api.unifiPush(true), (r) => setPush({ ...r, kind: 'alias' }))} title={t('Pokazuje, które aliasy zostałyby zmienione w UniFi — niczego nie zapisuje')}>{busy === 'pushdry' ? t('Liczę…') : t('Podgląd wysyłki aliasów')}</button>
            <button class="btn ghost" disabled={!ready || !!busy} onClick={() => ask('Zapisać aliasy z IPAM w kontrolerze UniFi? Zmieni to nazwy klientów w UniFi.', { confirm: 'Wyślij', danger: false, title: 'Wyślij aliasy do UniFi' }).then((yes) => yes && act('push', () => api.unifiPush(false), (r) => { setPush({ ...r, kind: 'alias' }); api.unifi().then(setC); notify(r.ok ? t('Wysłano aliasów: {n}', { n: r.pushed }) : 'Wysyłka z błędami', r.ok ? 'ok' : 'error'); }))}>{busy === 'push' ? t('Wysyłam…') : t('Wyślij aliasy do UniFi')}</button>
            <button class="btn ghost" disabled={!ready || !!busy} onClick={() => act('resdry', () => api.unifiReserve(true), (r) => setPush({ ...r, kind: 'reserve' }))} title={t('Pokazuje, które rezerwacje DHCP (wpisy o statusie „Zarezerwowany” z MAC) zostałyby ustawione w UniFi — niczego nie zapisuje')}>{busy === 'resdry' ? t('Liczę…') : t('Podgląd rezerwacji DHCP')}</button>
            <button class="btn ghost" disabled={!ready || !!busy} onClick={() => ask('Ustawić w UniFi rezerwacje DHCP (stałe adresy) dla wpisów „Rezerwacja DHCP” z IPAM?', { confirm: 'Wyślij', danger: false, title: 'Wyślij rezerwacje DHCP do UniFi' }).then((yes) => yes && act('res', () => api.unifiReserve(false), (r) => { setPush({ ...r, kind: 'reserve' }); api.unifi().then(setC); notify(r.ok ? t('Wysłano rezerwacji: {n}', { n: r.pushed }) : 'Wysyłka z błędami', r.ok ? 'ok' : 'error'); }))}>{busy === 'res' ? t('Wysyłam…') : t('Wyślij rezerwacje DHCP do UniFi')}</button>
            <button class="btn ghost" disabled={!ready || !!busy} onClick={() => sync(true)}>{busy === 'dry' ? t('Liczę…') : t('Podgląd')}</button>
            <button class="btn primary" disabled={!ready || !!busy} onClick={() => sync(false)}>{busy === 'sync' ? t('Synchronizuję…') : t('Synchronizuj teraz')}</button>
          </div>
        </div>
      )}
      {diag && (
        <div class="last-run">
          <div><b>{t('Dostęp klucza do konsol')}</b> ({t('tylko odczyt, nic nie zostało zmienione')})</div>
          {diag.results.map((d) => (
            <div class="small-text">
              <b>{d.console}</b>: Integration API {d.integration.ok ? `✔ ${t('działa')}` : `✖ ${d.integration.status || t(d.integration.error)}`} · {t('klasyczne API (aliasy)')} {d.legacy.ok ? `✔ ${t('odczyt działa')}` : `✖ ${d.legacy.status || t(d.legacy.error)}`}
              {!d.legacy.ok && d.legacy.status > 0 && <div class="muted">{t('Ten klucz nie ma dostępu do klasycznego API — zapisu aliasów z IPAM do UniFi nie da się nim zrobić.')}</div>}
              {d.legacy.ok && <div class="muted">{t('Odczyt działa, więc zapis aliasów jest prawdopodobnie możliwy; potwierdzi to dopiero faktyczna próba zapisu.')}</div>}
            </div>
          ))}
        </div>
      )}
      {push && (
        <div class={`last-run ${push.ok ? 'ok' : 'bad'}`}>
          <div><b>{push.kind === 'reserve' ? (push.dry ? t('Podgląd rezerwacji DHCP (nic nie zapisano)') : t('Wysyłka rezerwacji DHCP do UniFi')) : push.dry ? t('Podgląd wysyłki aliasów (nic nie zapisano)') : t('Wysyłka aliasów do UniFi')}</b> · {when(push.at)}{!push.dry && ` · ${t('wysłano {n}', { n: push.pushed })}`}</div>
          {push.results.map((r) => (
            <div class="small-text">
              <b>{r.site}</b>
              {r.planned.map((p) => <div class="diff-line"><span class="mono">{p.ip}</span> <s>{p.from || '∅'}</s> → <b>{p.to}</b></div>)}
              {r.skipped.map((p) => <div class="muted"><span class="mono">{p.ip}</span> {t('pominięto:')} {t(p.reason)}</div>)}
              {r.errors.map((e) => <div class="error-text">{t(e)}</div>)}
              {!r.planned.length && !r.skipped.length && !r.errors.length && <div class="muted">{push.kind === 'reserve' ? t('Wszystkie rezerwacje są już zgodne.') : t('Wszystkie aliasy są już zgodne.')}</div>}
            </div>
          ))}
        </div>
      )}
      {res && <SyncResult r={res} />}
      <p class="muted small-text">{t('Wymaga konsoli z UniFi OS ≥ 5.0.3 online w chmurze Ubiquiti (limit: 100 zapytań/min na konsolę). Istniejące wpisy i sieci nie są nadpisywane — uzupełniane są tylko puste pola, a rozbieżne MAC-i są zgłaszane jako ostrzeżenia.')}</p>
    </section>
  );
}

function Azure({ tenants, notify }) {
  const [c, setC] = useState(null);
  const [f, setF] = useState({ directory_id: '', client_id: '', client_secret: '' });
  const [busy, setBusy] = useState('');
  const [res, setRes] = useState(null);
  const [diag, setDiag] = useState(null);
  useEffect(() => { api.azure().then((r) => { setC(r); setRes(r.last); setF((x) => ({ ...x, directory_id: r.directory_id, client_id: r.client_id })); }).catch((e) => notify(e.message, 'error')); }, []);
  if (!c) return null;
  const act = async (name, fn, done) => {
    setBusy(name);
    try { done(await fn()); } catch (e) { notify(e.message, 'error'); }
    setBusy('');
  };
  const save = () => act('save', () => api.saveAzure(f), (r) => { setC(r); setF({ ...f, client_secret: '' }); notify('Zapisano'); });
  const discover = () => act('discover', api.azureDiscover, (r) => { setC(r); notify(t('Znaleziono subskrypcji: {n}', { n: r.subscriptions.length })); });
  const patch = (changes) => act('patch', () => api.saveAzure(changes), setC);
  const sync = (dry) => act(dry ? 'dry' : 'sync', () => api.azureSync(dry), (r) => { setRes(r); notify(dry ? 'Podgląd gotowy' : r.ok ? 'Synchronizacja zakończona' : 'Synchronizacja z błędami', r.ok ? 'ok' : 'error'); });
  const ready = c.secret_set && c.tenant_id && c.subscriptions.some((x) => x.enabled);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <section class="card span-2">
      <h3>Azure (VNet)</h3>
      <p class="muted small-text">{t('Import z Azure przez Service Principal (tylko odczyt, rola Reader): każda subskrypcja to lokalizacja, każda podsieć VNetu to sieć (z bramą .1), a interfejsy sieciowe maszyn wirtualnych, private endpointy i wewnętrzne load balancery trafiają jako wpisy.')}</p>
      <div class="form-grid">
        <Field label="Directory (tenant) ID" hint="Microsoft Entra ID → Overview"><input class="mono" value={f.directory_id} onInput={set('directory_id')} placeholder="00000000-0000-0000-0000-000000000000" /></Field>
        <Field label="Client (application) ID" hint="App registration → Overview"><input class="mono" value={f.client_id} onInput={set('client_id')} placeholder="00000000-0000-0000-0000-000000000000" /></Field>
        <Field label="Client secret" span hint={c.secret_set ? 'zapisany — wpisz nowy, by go zmienić (pamiętaj o dacie ważności sekretu)' : 'Certificates & secrets → New client secret (wartość, nie ID)'}>
          <input type="password" autocomplete="off" value={f.client_secret} placeholder={c.secret_set ? t('(zapisany)') : ''} onInput={set('client_secret')} /></Field>
      </div>
      <div class="form-actions">
        <button class="btn primary" disabled={!!busy || !f.directory_id || !f.client_id || (!c.secret_set && !f.client_secret)} onClick={save}>{t('Zapisz dane SPN')}</button>
        <button class="btn ghost" disabled={!c.secret_set || !!busy} onClick={discover} title={t('Loguje się jako SPN i wczytuje subskrypcje — to także test danych logowania')}>{busy === 'discover' ? t('Szukam…') : t('Pobierz listę subskrypcji')}</button>
      </div>
      {c.subscriptions.length > 0 && (
        <div class="unifi-consoles">
          <h4>{t('Subskrypcje do synchronizacji')}</h4>
          {c.subscriptions.map((x) => (
            <label class="toggle"><input type="checkbox" checked={x.enabled} onChange={(e) => patch({ subscriptions: c.subscriptions.map((y) => ({ id: y.id, enabled: y.id === x.id ? e.target.checked : y.enabled })) })} /> <b>{x.name}</b> <span class="muted small-text mono">{x.id}</span></label>
          ))}
          <div class="form-grid">
            <Field label="Tenant dla zaimportowanych lokalizacji" hint="Każda subskrypcja trafi do osobnej lokalizacji o jej nazwie">
              <select value={c.tenant_id ?? ''} onChange={(e) => patch({ tenant_id: e.target.value ? Number(e.target.value) : null })}>
                <option value="">{t('— wybierz —')}</option>
                {tenants.map((t) => <option value={t.id}>{t.name}</option>)}
              </select></Field>
          </div>
          <label class="toggle"><input type="checkbox" checked={c.auto_sync} onChange={(e) => patch({ auto_sync: e.target.checked })} /> {t('Synchronizuj automatycznie co godzinę')}</label>
          <div class="form-actions">
            <button class="btn ghost" disabled={!c.subscriptions.some((x) => x.enabled) || !!busy} onClick={() => act('diag', api.azureDiagnose, setDiag)} title={t('Tylko odczyt — pokazuje, ile VNetów, interfejsów i load balancerów widzi SPN, albo czego mu brakuje')}>{busy === 'diag' ? t('Sprawdzam…') : t('Sprawdź dostęp')}</button>
            <button class="btn ghost" disabled={!ready || !!busy} onClick={() => sync(true)}>{busy === 'dry' ? t('Liczę…') : t('Podgląd')}</button>
            <button class="btn primary" disabled={!ready || !!busy} onClick={() => sync(false)}>{busy === 'sync' ? t('Synchronizuję…') : t('Synchronizuj teraz')}</button>
          </div>
        </div>
      )}
      {diag && (
        <div class="last-run">
          <div><b>{t('Dostęp SPN do subskrypcji')}</b> ({t('tylko odczyt, nic nie zostało zmienione')})</div>
          {diag.results.map((d) => (
            <div class="small-text"><b>{d.subscription}</b>: VNet {d.vnets ?? '✖'} · {t('interfejsy')} {d.interfaces ?? '✖'} · load balancer {d.load_balancers ?? '✖'}
              {(d.errors ?? []).map((e) => <div class="error-text">{t(e.replace(/^[a-z_]+: /, ''))}</div>)}</div>
          ))}
        </div>
      )}
      {res && <SyncResult r={res} azure />}
      <p class="muted small-text">{t('Istniejące wpisy i sieci nie są nadpisywane — uzupełniane są tylko puste pola. Podsieci większe niż /16 i IPv6 są pomijane. Adresy zarezerwowane przez Azure (.0–.3 i ostatni) nie trafiają do wpisów.')}</p>
    </section>
  );
}

function Integrations({ notify, tenants }) {
  return (
    <div class="admin-grid">
      <GoogleLogin notify={notify} />
      <Unifi tenants={tenants} notify={notify} />
      <Azure tenants={tenants} notify={notify} />
    </div>
  );
}

function Notifications({ notify }) {
  const [c, setC] = useState(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.notifyConfig().then(setC).catch((e) => notify(e.message, 'error'));
  useEffect(() => { load(); }, []);
  if (!c) return <section class="card span-2"><h3>{t('Powiadomienia')}</h3><p class="muted">{t('Ładowanie…')}</p></section>;
  const save = async (patch = {}) => {
    setBusy(true);
    try { setC(await api.saveNotify({ enabled: c.enabled, kind: c.kind, events: c.events, url, ...patch })); setUrl(''); notify('Zapisano'); }
    catch (e) { notify(e.message, 'error'); }
    setBusy(false);
  };
  const test = async () => {
    setBusy(true);
    try { await api.testNotify(); notify('Wysłano wiadomość testową'); await load(); } catch (e) { notify(e.message, 'error'); }
    setBusy(false);
  };
  const ev = (k, label) => <label class="toggle"><input type="checkbox" checked={c.events[k]} onChange={(e) => setC({ ...c, events: { ...c.events, [k]: e.target.checked } })} /> {t(label)}</label>;
  return (
    <section class="card span-2">
      <h3>{t('Powiadomienia')}</h3>
      <p class="muted small-text">{t('Wiadomość trafia na ntfy albo na webhook (Slack, Discord, Home Assistant…), gdy skan lub UniFi znajdzie coś nowego. Wiele znalezisk z jednego skanu to jedna wiadomość.')}</p>
      <div class="form-grid">
        <label class="toggle span"><input type="checkbox" checked={c.enabled} onChange={(e) => setC({ ...c, enabled: e.target.checked })} /> {t('Wysyłaj powiadomienia')}</label>
        <Field label="Rodzaj">
          <select value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value })}>
            <option value="ntfy">ntfy</option><option value="webhook">{t('Webhook (JSON)')}</option>
          </select>
        </Field>
        <Field label="Adres URL" hint={c.url_set ? t('zapisany: {host} — wpisz nowy, by go zmienić', { host: c.url_host }) : c.kind === 'ntfy' ? 'np. https://ntfy.sh/twoj-temat' : 'np. https://hooks.slack.com/…'}>
          <input type="url" autocomplete="off" value={url} placeholder={c.url_set ? t('(zapisany)') : 'https://'} onInput={(e) => setUrl(e.target.value)} />
        </Field>
        <div class="event-list span"><span>{t('Powiadamiaj o')}</span>
          {ev('new_host', 'Nowe urządzenia w sieci')}
          {ev('moved', 'Urządzenie zmieniło adres')}
          {ev('mac_change', 'Zmiana adresu MAC')}
        </div>
        <footer>
          <button type="button" class="btn ghost" disabled={busy || !c.url_set} onClick={test}>{t('Wyślij test')}</button>
          <button type="button" class="btn primary" disabled={busy} onClick={() => save()}>{t('Zapisz')}</button>
        </footer>
      </div>
      {c.last && <p class={`small-text ${c.last.ok ? 'muted' : 'error-text'}`} role={c.last.ok ? undefined : 'alert'}>
        {c.last.ok ? t('Ostatnia wiadomość: {n} zdarzeń, {when}', { n: c.last.count, when: new Date(c.last.ts).toLocaleString(locale()) }) : t('Ostatnia wysyłka nie powiodła się: {err}', { err: c.last.error })}</p>}
    </section>
  );
}

function Settings({ notify }) {
  const [reg, setReg] = useState(true);
  const [v6, setV6] = useState(false);
  const [sys, setSys] = useState(null);
  useEffect(() => { api.me().then((r) => { setReg(r.registration_open); setV6(!!r.ipv6_enabled); }); api.system().then(setSys).catch((e) => notify(e.message, 'error')); }, []);
  const toggle = async () => {
    try { setReg((await api.setSettings({ registration_open: !reg })).registration_open); } catch (e) { notify(e.message, 'error'); }
  };
  const toggleV6 = async () => {
    try { setV6((await api.setSettings({ ipv6_enabled: !v6 })).ipv6_enabled); notify('Zapisano'); } catch (e) { notify(e.message, 'error'); }
  };
  return (
    <div class="admin-grid">
      <section class="card">
        <h3>IPv6</h3>
        <label class="toggle"><input type="checkbox" checked={v6} onChange={toggleV6} /> {t('Włącz planowanie IPv6')}</label>
        <p class="muted small-text">{t('Po włączeniu każdy tenant może osobno zaznaczyć, że używa IPv6. Tenanty bez IPv6 nie pokazują żadnych opcji IPv6. Zaplanowane prefiksy zostają w bazie, gdy wyłączysz tę opcję.')}</p>
      </section>
      <section class="card">
        <h3>{t('Dostęp')}</h3>
        <label class="toggle"><input type="checkbox" checked={reg} onChange={toggle} /> {t('Otwarta rejestracja nowych użytkowników')}</label>
        <p class="muted small-text">{t('Nowe konta nie mają dostępu do żadnych danych, dopóki nie nadasz im roli. Pierwsze konto w systemie zawsze może się zarejestrować.')}</p>
      </section>
      <section class="card">
        <h3>{t('System')}</h3>
        {sys ? (
          <dl class="kv">
            <dt>{t('Wersja')}</dt><dd class="mono" title={`commit ${sys.commit}`}>{sys.version}{sys.commit !== 'unknown' && ` (${sys.commit.slice(0, 7)})`}</dd>
            <dt>{t('Rozmiar bazy')}</dt><dd>{bytes(sys.db_bytes)}</dd>
            <dt>{t('Tenanty / lokalizacje')}</dt><dd>{sys.counts.tenants} / {sys.counts.sites}</dd>
            <dt>{t('Sieci / wpisy')}</dt><dd>{sys.counts.networks} / {sys.counts.entries}</dd>
            <dt>{t('Użytkownicy')}</dt><dd>{sys.counts.users}</dd>
            <dt>{t('Skan okresowy')}</dt><dd>{sys.scan_interval_min > 0 ? t('co {n} min', { n: sys.scan_interval_min }) : t('wyłączony')}</dd>
            <dt>{t('Kopie lokalne')}</dt><dd class="mono">{sys.backup_dir ?? t('wyłączone')}</dd>
            <dt>Node.js</dt><dd class="mono">{sys.node}</dd>
          </dl>
        ) : <p class="muted">{t('Ładowanie…')}</p>}
      </section>
      <Notifications notify={notify} />
    </div>
  );
}

export function Admin({ tab, tenants, me, notify, onUsersChanged }) {
  return (
    <div class="page">
      <header class="page-head">
        <div>
          <div class="crumb">{t('Administracja')}</div>
          <h1>{t('Panel administratora')}</h1>
        </div>
      </header>
      <nav class="tabs" aria-label={t('Sekcje')}>
        {TABS.map(([k, label, icon]) => (
          <a aria-current={tab === k ? 'page' : undefined} class={tab === k ? 'on' : ''} href={`#/admin/${k}`}><Icon name={icon} size={16} />{t(label)}</a>
        ))}
      </nav>
      {tab === 'users' && <Users tenants={tenants} me={me} notify={notify} onChanged={onUsersChanged} />}
      {tab === 'integrations' && <Integrations notify={notify} tenants={tenants} />}
      {tab === 'backups' && <Backups notify={notify} />}
      {tab === 'settings' && <Settings notify={notify} />}
      {tab === 'audit' && <Audit />}
    </div>
  );
}
