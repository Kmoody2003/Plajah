import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, FileText, PenLine } from 'lucide-react';
import { Button } from '../ui';
import { printHtml } from '../crm/crmPrint';
import { SIGNED_CSS, signedHtml } from '../../services/tela/sign/signedPaper';
import type { AdDeskApi, DeskState } from '../../services/fast/adSalesClient';
import type { PaperKind } from '../../services/fast/adPapers';
import { Chip } from './Sheet';

/**
 * AdSigning — an order or an affidavit signed online with Tela Sign, inside its own sheet of the ad desk.
 *
 * The person who signs gets a link by email, or signs here from their own Plajah account. What was signed is kept word
 * for word by the server; this only says how it stands.
 */
export interface SigningProps {
  s: DeskState; kind: PaperKind; id: string; busy: boolean; /** Who will most likely sign. */ who: { name?: string; title?: string; email?: string }; /** Why it cannot be sent yet. */ first?: string;
  sign: (w: Parameters<AdDeskApi['sign']>[0], done?: string) => Promise<DeskState | null>; signed: AdDeskApi['signed']; reload: () => Promise<void>; say: (t: string) => void; onSent?: (to: string) => void;
}
export const signOf = (s: DeskState, kind: PaperKind, id: string) => s.signs?.find((x) => x.kind === kind && x.ref === id && x.state !== 'draft');

const AdSigning: React.FC<SigningProps> = ({ s, kind, id, busy, who, first, sign, signed, reload, say, onSent }) => {
  const x = signOf(s, kind, id); const [form, setForm] = useState<{ here: boolean; name: string; title: string; email: string } | null>(null); const [link, setLink] = useState(''); const [copied, setCopied] = useState(false); const [work, setWork] = useState(false); const wait = busy || work; const thing = kind === 'order' ? 'order' : 'affidavit';
  const when = (ms: number) => new Date(ms).toLocaleString('en-US', { timeZone: s.tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  // Signed in another tab, or by somebody else a moment ago: look again when this one is back in front.
  const again = useRef(reload); again.current = reload; const waiting = x?.state === 'sent';
  useEffect(() => { if (!waiting) return; const look = () => { if (!document.hidden) void again.current(); }; window.addEventListener('focus', look); const t = setInterval(look, 30_000); return () => { window.removeEventListener('focus', look); clearInterval(t); }; }, [waiting]);
  useEffect(() => { if (!waiting) setLink(''); }, [waiting]);
  /** The tab opens with the click, or the browser would keep it shut; the page follows when the server has answered. */
  const signHere = async (w: Parameters<AdDeskApi['sign']>[0]) => { const tab = window.open('', '_blank'); const r = await sign(w); if (r?.link && tab) { tab.opener = null; tab.location.href = r.link; } else { tab?.close(); if (r?.link) setLink(r.link); } return r; };
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); if (!form) return; const w = { do: 'send' as const, kind, ref: id, name: form.name.trim(), title: form.title.trim(), email: form.email.trim(), here: form.here };
    const r = form.here ? await signHere(w) : await sign(w); if (!r) return; setForm(null); if (form.here) return; if (r.mailed) onSent?.(w.name); else if (r.link) setLink(r.link);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { say('Copying did not work. Select the link and copy it.'); } };
  const print = async () => { setWork(true); try { const p = await signed(kind, id); printHtml(p.title, signedHtml({ ...p, tz: s.tz }), SIGNED_CSS); } catch (e: any) { say(e?.message || 'The signed copy could not be read.'); } finally { setWork(false); } };
  const open = () => setForm({ here: kind === 'affidavit', name: x?.who.name ?? who.name ?? '', title: x?.who.title ?? who.title ?? '', email: x?.who.email ?? who.email ?? '' });
  const ask = first ? <p className="cr-soft">{first}</p> : <Button variant="secondary" icon={<PenLine />} disabled={wait} onClick={open}>{x ? 'Ask again' : kind === 'order' ? 'Ask them to sign it' : 'Sign it online'}</Button>;

  return <section className="ad-sign" aria-label={`Signature on the ${thing}`}><h3>Signature</h3>
    {!s.signing && !x ? <p className="cr-soft">Signing online is not switched on on this server yet. Print the {thing} and sign it by hand.</p>
    : form ? <form className="wk-form" onSubmit={(e) => void send(e)}>
      {kind === 'affidavit' && <div className="cr-chips ad-wide"><Chip on={form.here} onClick={() => setForm({ ...form, here: true })}>I sign it</Chip><Chip on={!form.here} onClick={() => setForm({ ...form, here: false })}>Somebody else at the station</Chip></div>}
      <label>{form.here ? 'Your full name' : 'Who signs it?'}<input required autoFocus autoComplete="off" maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label><label>{form.here ? 'Your title' : 'Their title'}<input maxLength={80} autoComplete="off" placeholder={kind === 'order' ? 'Owner' : 'Traffic manager'} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
      <label className="ad-wide">{form.here ? 'Your email, for your copy' : 'Their email'}<input required type="email" maxLength={200} autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
      <p className="cr-soft ad-wide">{form.here ? 'It opens in a new tab. You sign from your own Plajah account, and can confirm with your fingerprint or face.' : 'They get a link by email and do not need a Plajah account.'}{kind === 'affidavit' ? ' If the advertiser wants a notary, print it and sign it in front of one instead.' : ''}</p>
      <div className="wk-row ad-wide"><Button type="submit" variant="primary" loading={wait}>{form.here ? 'Read and sign' : 'Send it to sign'}</Button><Button type="button" variant="ghost" onClick={() => setForm(null)}>Not now</Button></div></form>
    : !x ? ask
    : x.state === 'signed' ? <><p><Check size={16} aria-hidden="true" /> <b>Signed by {x.who.name}</b>, {when(x.signedAt!)}{x.sealed ? '. Confirmed on their own device' : ''}.</p>{x.changed && <p className="cr-warn">The order was changed after that. What they signed is kept as it was.</p>}<div className="wk-row"><Button variant="secondary" icon={<FileText />} loading={wait} onClick={() => void print()}>Print the signed copy</Button>{x.changed && ask}</div></>
    : x.state === 'sent' ? <><p><b>Waiting for {x.who.name}.</b> {x.who.here ? 'It is signed from their own Plajah account.' : x.mailed ? `Emailed to ${x.who.email} ${when(x.mailed)}.` : `The email to ${x.who.email} did not leave. Give them the link yourself.`}{x.opened ? ` Opened ${when(x.opened)}.` : ''}</p>{x.changed && <p className="cr-warn">The order was changed since then. Take it back and ask again, or they sign the old one.</p>}
      {link && <div className="ad-copy"><input readOnly aria-label="Link to sign" value={link} onFocus={(e) => e.target.select()} /><Button variant="secondary" icon={copied ? <Check /> : <Copy />} onClick={() => void copy()}>{copied ? 'Copied' : 'Copy link'}</Button></div>}
      <div className="wk-row">{x.who.here ? <Button variant="primary" icon={<PenLine />} disabled={wait} onClick={() => void signHere({ do: 'again', kind, ref: id })}>Read and sign</Button> : <Button variant="secondary" disabled={wait} onClick={() => void sign({ do: 'again', kind, ref: id }).then((r) => { if (r?.mailed) setLink(''); else if (r?.link) setLink(r.link); })}>{x.mailed ? 'Send it again' : 'Try the email again'}</Button>}<Button variant="ghost" disabled={wait} onClick={() => void sign({ do: 'stop', kind, ref: id }, 'Taken back. The link does not work any more.')}>Take it back</Button></div></>
    : <><p className={x.state === 'declined' ? 'cr-warn' : 'cr-soft'}>{x.state === 'declined' ? `${x.who.name} did not sign it: “${x.why ?? ''}”` : x.state === 'expired' ? `${x.who.name} did not sign it within 30 days.` : `You took it back from ${x.who.name}.`}</p>{ask}</>}
  </section>;
};
export default AdSigning;
