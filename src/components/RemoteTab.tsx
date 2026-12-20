import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Smartphone, Trash2, Plus, X, Copy } from 'lucide-react';
import type { RemoteInfo } from '../types';
import { isRemoteClient, androidApp } from '../webapi';
import { Switch, timeAgo, Segmented } from './ui';

const APK_URL = 'https://github.com/Dookie234/dual/releases/latest/download/DualRemote.apk';

/** Settings > Remote: pair a phone by QR code and control Dual from it. */
export function RemoteTab() {
  if (isRemoteClient()) return <PhoneSide />;
  return <PcSide />;
}

function PhoneSide() {
  return (
    <>
      <h3>Remote</h3>
      <p className="muted" style={{ marginTop: -12, fontSize: 13, lineHeight: 1.55 }}>You're controlling Dual on your PC from this phone. Pairing and removing phones is done on the PC, in Settings → Remote.</p>
      {androidApp() && (
        <div className="field">
          <div><div className="lbl">Connect to a different PC</div><div className="hint">Scan a new QR code from Dual on that PC.</div></div>
          <button className="btn secondary press" onClick={() => androidApp()!.rescan()}>Scan QR code</button>
        </div>
      )}
    </>
  );
}

function PcSide() {
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  const [name, setName] = useState('My phone');
  const [qr, setQr] = useState<{ svg: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    window.dual.remoteInfo().then(setInfo).catch(() => {});
    return window.dual.onEvent((ev) => { if (ev.type === 'remote') setInfo(ev.remote); });
  }, []);

  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr((e as Error).message.replace(/^Error:\s*/, '')); } finally { setBusy(false); } };
  const add = () => run(async () => {
    const r = await window.dual.remoteAdd(name.trim() || 'Phone');
    setInfo(r.info);
    const svg = await QRCode.toString(r.url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } });
    setQr({ svg, url: r.url });
  });
  const remove = (id: string) => { if (confirm !== id) return setConfirm(id); setConfirm(''); run(async () => setInfo(await window.dual.remoteRemove(id))); };

  return (
    <>
      <h3>Remote</h3>
      <p className="muted" style={{ marginTop: -12, fontSize: 13, lineHeight: 1.55 }}>
        Control Dual from your phone: see your chats and your friend's, send prompts, stop and steer the agents.
      </p>
      <div className="field">
        <div><div className="lbl">Allow remote control</div><div className="hint">{info?.enabled ? (info.listening ? `Listening on ${info.ip}:${info.port}` : info.error || 'Starting…') : 'Off: no phone can connect.'}</div></div>
        <Switch on={!!info?.enabled} onChange={(v) => run(async () => setInfo(await window.dual.remoteSet({ enabled: v })))} label="Allow remote control" />
      </div>
      <div className="field">
        <div><div className="lbl">Connect over</div><div className="hint">{info?.network === 'tailscale' ? 'Tailscale: works from anywhere, the phone needs the Tailscale app.' : 'Wi-Fi: the phone must be on the same Wi-Fi as this PC.'}</div></div>
        <Segmented id="remote-net" value={info?.network || 'wifi'} onChange={(v) => run(async () => setInfo(await window.dual.remoteSet({ network: v })))} options={[{ value: 'wifi' as const, label: 'Wi-Fi' }, { value: 'tailscale' as const, label: 'Tailscale' }]} />
      </div>
      {info && info.network === 'tailscale' && !info.tailscale && <div className="share-err" style={{ marginTop: 8 }}>Tailscale isn't connected on this PC. Open Tailscale and sign in first.</div>}
      {info && info.network === 'wifi' && !info.canWifi && <div className="share-err" style={{ marginTop: 8 }}>This PC isn't on a Wi-Fi or local network right now.</div>}

      <div className="field col">
        <div><div className="lbl">Pair a phone</div><div className="hint">1. Install the Dual Remote app (Android): <a href={APK_URL} target="_blank" rel="noreferrer">download the APK</a>. {info?.network === 'tailscale' ? '2. Turn on Tailscale on the phone.' : '2. Connect the phone to the same Wi-Fi as this PC.'} 3. Scan the QR code with the app.</div></div>
        {!qr ? (
          <div className="row" style={{ display: 'flex', gap: 8 }}>
            <input className="input" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} aria-label="Phone name" style={{ flex: 1 }} />
            <button className="btn primary press" disabled={busy || !info || (info.network === 'tailscale' ? !info.tailscale : !info.canWifi && !info.tailscale)} onClick={add}><Plus />Show QR code</button>
          </div>
        ) : (
          <div className="qr-box">
            <div className="qr" dangerouslySetInnerHTML={{ __html: qr.svg }} aria-label="QR code for pairing" role="img" />
            <div className="qr-side">
              <div className="lbl">Scan with the Dual Remote app</div>
              <div className="hint">Or with the phone's camera to open Dual in the browser. This code is a key to your Dual: don't share it. Only show it to people you trust.</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn secondary press" onClick={() => { navigator.clipboard.writeText(qr.url).then(() => setCopied(true)); }}><Copy />{copied ? 'Copied' : 'Copy link'}</button>
                <button className="btn secondary press" onClick={() => { setQr(null); setCopied(false); }}><X />Done</button>
              </div>
            </div>
          </div>
        )}
      </div>

      {!!info?.devices.length && (
        <div className="field col">
          <div className="lbl">Paired phones</div>
          {info.devices.map((d) => (
            <div className="conn" key={d.id}>
              <Smartphone size={16} />
              <div className="info"><div className="lbl">{d.name}</div><div className="path">{d.online ? 'Connected now' : d.lastSeen ? `Last used ${timeAgo(d.lastSeen)}` : 'Not used yet'}</div></div>
              <button className="btn secondary press" onClick={() => remove(d.id)} style={confirm === d.id ? { color: 'var(--err)' } : undefined}><Trash2 />{confirm === d.id ? 'Click again' : 'Remove'}</button>
            </div>
          ))}
        </div>
      )}
      {err && <div className="share-err" role="alert">{err}</div>}
    </>
  );
}
