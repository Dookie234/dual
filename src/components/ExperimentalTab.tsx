import { useState } from 'react';
import { Switch } from './ui';
import { androidApp } from '../webapi';

/** Only in the phone apps: features still being tried out. */
export function ExperimentalTab() {
  const [on, setOn] = useState(false);
  const app = androidApp();
  return (
    <>
      <h3>Experimental</h3>
      <p className="muted" style={{ marginTop: -12, fontSize: 13, lineHeight: 1.55 }}>Features still being tried out. They may be rough or missing things.</p>
      <div className="field">
        <div>
          <div className="lbl">Native app</div>
          <div className="hint">Use the phone's own screens instead of this web view: a native chat list, chat and message box. For now it has your chats (not your friend's), sending to Claude, Codex or both, and stop. Turn it off again from the native app's menu.</div>
        </div>
        <Switch on={on} onChange={(v) => { setOn(v); if (v && app?.setNative) setTimeout(() => app.setNative!(true), 250); }} label="Native app" />
      </div>
    </>
  );
}
