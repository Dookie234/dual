import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import type { AgentId, AgentPrefs, CodexModel } from '../types';
import { AGENT_NAME } from '../types';
import { AgentMark, Switch } from './ui';
import { Zap } from 'lucide-react';

export const CLAUDE_MODELS = [
  { id: '', name: 'Default', desc: 'Your Claude Code default' },
  { id: 'opus', name: 'Opus 5.5', desc: 'Most capable for hard, long work' },
  { id: 'sonnet', name: 'Sonnet 5.5', desc: 'Fast and smart for everyday coding' },
  { id: 'haiku', name: 'Haiku 5.5', desc: 'Fastest, lightest' },
  { id: 'claude-fable-5-2', name: 'Fable 5.2', desc: 'Claude Fable' },
];
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

const EFFORT_LABEL: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra', persistent: 'Persistent', minimal: 'Minimal', none: 'None' };
export const effortLabel = (e: string) => EFFORT_LABEL[e] || e.charAt(0).toUpperCase() + e.slice(1);

let codexCache: CodexModel[] | null = null;
let codexLoading: Promise<CodexModel[]> | null = null;
export function loadCodexModels(force = false) {
  if (codexCache && !force) return Promise.resolve(codexCache);
  if (!codexLoading) codexLoading = window.dual.codexModels().then((m) => { codexCache = m || []; codexLoading = null; return codexCache; }, () => { codexLoading = null; return []; });
  return codexLoading;
}
export function useCodexModels() {
  const [list, setList] = useState<CodexModel[]>(codexCache || []);
  useEffect(() => { loadCodexModels().then(setList); }, []);
  return list;
}

/** Short label for the composer chip. */
export function shortModel(agent: AgentId, id: string | undefined, codex: CodexModel[]) {
  if (!id) {
    if (agent === 'codex') { const d = codex.find((m) => m.isDefault); return d ? d.name.replace(/^GPT-/i, '') : 'Default'; }
    return 'Default';
  }
  if (agent === 'claude') return CLAUDE_MODELS.find((m) => m.id === id)?.name.split(' ')[0] || id;
  return (codex.find((m) => m.id === id)?.name || id).replace(/^GPT-/i, '');
}

/** Discrete slider over effort levels. '' = the model's default. */
function EffortSlider({ levels, value, def, descs, onChange, agent }: { levels: string[]; value: string; def: string | null; descs?: Record<string, string>; onChange: (v: string) => void; agent: AgentId }) {
  if (!levels.length) return null;
  const shown = value && levels.includes(value) ? value : def && levels.includes(def) ? def : null;
  const idx = shown ? levels.indexOf(shown) : -1;
  const pct = idx < 0 ? 0 : levels.length === 1 ? 100 : (idx / (levels.length - 1)) * 100;
  return (
    <div className="effort">
      <div className="effort-head">
        <span>Effort</span>
        <span className="effort-val">
          {shown ? effortLabel(shown) : 'Auto'}
          {!value && <span className="effort-def"> · default</span>}
        </span>
        {value && <button className="effort-reset press" onClick={() => onChange('')}>Reset</button>}
      </div>
      <div className={`effort-track${idx < 0 ? ' auto' : ''}`} style={{ ['--p' as string]: `${pct}%` }}>
        <input
          type="range" min={0} max={levels.length - 1} step={1} value={idx < 0 ? 0 : idx}
          aria-label={`${AGENT_NAME[agent]} effort`} aria-valuetext={shown ? effortLabel(shown) : 'Auto'}
          onChange={(e) => onChange(levels[Number(e.target.value)])}
        />
        <div className="effort-ticks">{levels.map((l, i) => <span key={l} className={i <= idx ? 'on' : ''} />)}</div>
      </div>
      <div className="effort-ends"><span>{effortLabel(levels[0])}</span><span>{effortLabel(levels[levels.length - 1])}</span></div>
      {shown && descs?.[shown] && <div className="effort-desc">{descs[shown]}</div>}
    </div>
  );
}

type Patch = { models?: AgentPrefs; efforts?: AgentPrefs; tiers?: AgentPrefs };

/** Codex "Fast" service tier for the selected model (if it has one). */
export function fastTier(codex: CodexModel[], model: string | undefined) {
  const m = codex.find((x) => x.id === model) || codex.find((x) => x.isDefault);
  return m?.tiers.find((t) => /fast/i.test(t.name) || t.id === 'priority') || null;
}
export const isFast = (tiers: AgentPrefs, codex: CodexModel[], model: string | undefined) => {
  const t = fastTier(codex, model);
  if (!t) return false;
  const v = tiers.codex;
  if (v) return v === t.id;
  const m = codex.find((x) => x.id === model) || codex.find((x) => x.isDefault);
  return m?.defaultTier === t.id;
};

function Section({ agent, models, efforts, tiers, codex, onChange }: { agent: AgentId; models: AgentPrefs; efforts: AgentPrefs; tiers: AgentPrefs; codex: CodexModel[]; onChange: (p: Patch) => void }) {
  const model = models[agent] || '';
  const effort = efforts[agent] || '';
  let options: { id: string; name: string; desc: string }[];
  let levels: string[]; let def: string | null = null; let descs: Record<string, string> | undefined;
  if (agent === 'claude') {
    options = CLAUDE_MODELS;
    levels = CLAUDE_EFFORTS;
  } else {
    const dflt = codex.find((m) => m.isDefault);
    options = [{ id: '', name: 'Default', desc: dflt ? `${dflt.name} (from your Codex config)` : 'From your Codex config' }, ...codex.map((m) => ({ id: m.id, name: m.name, desc: m.description }))];
    const cur = codex.find((m) => m.id === model) || dflt;
    levels = cur ? cur.efforts.map((e) => e.value) : [];
    def = cur?.defaultEffort || null;
    descs = cur ? Object.fromEntries(cur.efforts.map((e) => [e.value, e.description])) : undefined;
  }
  const pick = (id: string) => {
    const patch: { models: AgentPrefs; efforts?: AgentPrefs } = { models: { [agent]: id } };
    if (agent === 'codex' && effort) {
      const m = codex.find((x) => x.id === id) || codex.find((x) => x.isDefault);
      if (m && !m.efforts.some((e) => e.value === effort)) patch.efforts = { codex: '' }; // not supported by the new model
    }
    onChange(patch);
  };
  return (
    <div className="mp-section">
      <div className="mp-head"><AgentMark role={agent} size={12} /><span>{AGENT_NAME[agent]}</span></div>
      <div className="mp-list" role="listbox" aria-label={`${AGENT_NAME[agent]} model`}>
        {options.map((o) => (
          <button key={o.id || 'default'} role="option" aria-selected={o.id === model} className={`mp-item press${o.id === model ? ' sel' : ''}`} onClick={() => pick(o.id)} title={o.desc}>
            <span className="mp-text"><span className="mp-name">{o.name}</span>{o.desc && <span className="mp-desc">{o.desc}</span>}</span>
            {o.id === model && <Check className="mp-check" />}
          </button>
        ))}
        {agent === 'codex' && !codex.length && <div className="mp-empty">Loading Codex models…</div>}
      </div>
      <EffortSlider agent={agent} levels={levels} value={effort} def={def} descs={descs} onChange={(v) => onChange({ efforts: { [agent]: v } })} />
      {agent === 'codex' && (() => {
        const t = fastTier(codex, model);
        if (!t) return null;
        const on = isFast(tiers, codex, model);
        return (
          <div className="fast-row">
            <Zap className={`fast-ic${on ? ' on' : ''}`} />
            <span className="fast-text"><span className="mp-name">{t.name}</span><span className="mp-desc">{t.description}</span></span>
            <Switch on={on} label={`Codex ${t.name} mode`} onChange={(v) => onChange({ tiers: { codex: v ? t.id : 'default' } })} />
          </div>
        );
      })()}
    </div>
  );
}

export function ModelPanel({ agents, models, efforts, tiers, onChange }: { agents: AgentId[]; models: AgentPrefs; efforts: AgentPrefs; tiers: AgentPrefs; onChange: (p: Patch) => void }) {
  const codex = useCodexModels();
  return (
    <div className="mp" style={{ gridTemplateColumns: `repeat(${agents.length}, minmax(0, 1fr))` }}>
      {agents.map((a) => <Section key={a} agent={a} models={models} efforts={efforts} tiers={tiers} codex={codex} onChange={onChange} />)}
    </div>
  );
}
