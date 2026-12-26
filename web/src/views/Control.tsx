import { useState } from 'react';
import type { Mode, ModeWrite, ModeWriteResponse, Setting, SettingsResponse, SettingsWrite, SettingsWriteResponse } from '../../../shared/types.ts';
import { api, errorText } from '../api.ts';
import { useToast } from '../components/Toast.tsx';
import { Loading, Notice, Panel, PrimaryButton, QuietButton, Section, TextButton } from '../components/ui.tsx';
import { clockTime, nf, sentence, settingDigits, settingName } from '../format.ts';
import { useLoad } from '../hooks.ts';

const GROUP_TITLES = { heizen: 'Heizen', warmwasser: 'Warmwasser', lueften: 'Lüftungsstufen' };
const display = (s: Setting, value: number | null): string => `${nf(value, settingDigits(s))}${s.unit ? ` ${s.unit}` : ''}`;

function Stepper({ setting, value, disabled, onChange }: { setting: Setting; value: number | null; disabled: boolean; onChange: (value: number) => void }) {
  const name = settingName(setting);
  const step = (direction: 1 | -1): void => {
    const next = Math.round(((value ?? setting.min) + direction * setting.step) * 10) / 10;
    onChange(Math.min(setting.max, Math.max(setting.min, next)));
  };
  const button =
    'btn size-11 cursor-pointer rounded-full border border-ink/40 bg-panel text-xl font-semibold hover:bg-paper disabled:cursor-default disabled:opacity-40';
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line py-3 last:border-0">
      <div>
        <div className="font-medium">{name}</div>
        <div className="text-sm text-muted">
          {nf(setting.min, settingDigits(setting))} bis {display(setting, setting.max)}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={button}
          aria-label={`${name} verringern`}
          disabled={disabled || (value !== null && value <= setting.min)}
          onClick={() => step(-1)}
        >
          −
        </button>
        <output
          aria-label={name}
          className={`min-w-20 text-center font-display text-xl font-semibold tabular-nums ${value !== setting.value ? 'underline decoration-flow decoration-[3px] underline-offset-4' : ''}`}
        >
          {display(setting, value)}
        </output>
        <button
          type="button"
          className={button}
          aria-label={`${name} erhöhen`}
          disabled={disabled || (value !== null && value >= setting.max)}
          onClick={() => step(1)}
        >
          +
        </button>
      </div>
    </div>
  );
}

export function Control({ onChanged }: { onChanged: () => void }) {
  const { data, error, loading, reload, setData } = useLoad<SettingsResponse>('/api/settings');
  const [changes, setChanges] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  if (error && !data) return <Notice>{error}</Notice>;
  if (!data) return <Loading>Liest Einstellungen vom ISG …</Loading>;

  const settings = data.groups.flatMap((g) => g.items);
  const pending = settings.filter((s) => s.id in changes);
  const locked = data.readOnly || saving;

  const change = (s: Setting, value: number): void => {
    const { [s.id]: _dropped, ...rest } = changes;
    setChanges(value === s.value ? rest : { ...rest, [s.id]: value });
  };

  const setMode = async (mode: Mode): Promise<void> => {
    if (mode.value === data.mode?.value || !confirm(`Betriebsart auf „${sentence(mode.label)}“ stellen?`)) return;
    setSaving(true);
    try {
      const result = await api<ModeWriteResponse>('/api/mode', 'PUT', { value: mode.value } satisfies ModeWrite);
      setData({ ...data, mode: result.mode });
      toast(`Betriebsart: ${sentence(mode.label)}`);
      onChanged();
    } catch (err) {
      toast(errorText(err), true);
    }
    setSaving(false);
  };

  const save = async (): Promise<void> => {
    const list = pending.map((s) => `${settingName(s)}: ${display(s, changes[s.id] ?? null)}`).join('\n');
    if (!confirm(`Diese Werte in die Wärmepumpe schreiben?\n\n${list}`)) return;
    setSaving(true);
    try {
      const body: SettingsWrite = { changes: pending.flatMap((s) => (s.id in changes ? [{ id: s.id, value: changes[s.id]! }] : [])) };
      const result = await api<SettingsWriteResponse>('/api/settings', 'POST', body);
      setData({ ...data, groups: result.groups, readAt: Date.now() });
      setChanges({});
      toast('Gespeichert');
      onChanged();
    } catch (err) {
      toast(errorText(err), true);
    }
    setSaving(false);
  };

  return (
    <>
      <h1 className="font-display text-3xl font-semibold">Steuern</h1>
      <Section title="Betriebsart">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {data.modes.map((m) => {
            const current = m.value === data.mode?.value;
            return (
              <button
                key={m.value}
                type="button"
                aria-pressed={current}
                disabled={locked}
                onClick={() => void setMode(m)}
                className={`btn min-h-14 cursor-pointer rounded-xl border px-4 text-left font-display text-lg font-semibold disabled:cursor-default ${current ? 'border-ink bg-ink text-paper' : 'border-ink/40 bg-panel hover:bg-paper disabled:opacity-50'}`}
              >
                {sentence(m.label)}
              </button>
            );
          })}
        </div>
      </Section>

      {data.groups.map((group) => (
        <Section key={group.name} title={GROUP_TITLES[group.name]}>
          <Panel className="py-1 sm:py-1">
            {group.items.map((s) => (
              <Stepper key={s.id} setting={s} value={changes[s.id] ?? s.value} disabled={locked} onChange={(value) => change(s, value)} />
            ))}
          </Panel>
        </Section>
      ))}

      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <QuietButton disabled={!pending.length || saving} onClick={() => setChanges({})}>
          Verwerfen
        </QuietButton>
        <PrimaryButton disabled={!pending.length || locked} onClick={() => void save()}>
          {saving ? 'Speichert …' : 'Änderungen speichern'}
        </PrimaryButton>
      </div>
      <p className="mt-4 max-w-[70ch] text-sm text-muted">
        {data.readOnly
          ? 'Die App läuft im Nur-Lese-Modus.'
          : 'Änderungen werden direkt in die Wärmepumpe geschrieben. Solange das Energiemanagement aktiv ist, verschiebt der Sunny Home Manager die Solltemperaturen zeitweise selbst nach oben.'}{' '}
        Vom ISG gelesen um {clockTime(data.readAt)} Uhr.{' '}
        <TextButton disabled={loading} onClick={() => void reload(true).then(() => setChanges({}))}>
          {loading ? 'Liest …' : 'Neu lesen'}
        </TextButton>
      </p>
      {error && <p className="mt-2 text-sm text-bad">{error}</p>}
    </>
  );
}
