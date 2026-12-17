import { useState } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { APP_CATALOG, buildConfig, type AppConfig, type AppGroup, type AppKind, type CatalogEntry } from './model'

const GROUPS: AppGroup[] = ['Media', 'Collaborate', 'Productivity']

type Props = {
  activeApp: string | null
  onClose: () => void
  onLaunch: (kind: AppKind, config: AppConfig, title: string) => void
}

/** Grid of apps. Choosing one shows a short setup form, then opens it for everyone. */
export function AppLauncher({ activeApp, onClose, onLaunch }: Props) {
  const [selected, setSelected] = useState<CatalogEntry | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState('')

  function choose(entry: CatalogEntry) {
    setSelected(entry)
    setValues(Object.fromEntries(entry.fields.map(f => [f.key, f.initial ?? ''])))
    setError('')
  }

  function submit() {
    if (!selected) return
    if (activeApp) { setError(`Close "${activeApp}" before opening another app.`); return }
    const result = buildConfig(selected.kind, values)
    if ('error' in result) { setError(result.error); return }
    onLaunch(selected.kind, result.config, result.title)
  }

  return (
    <div className="launcher-overlay" onClick={onClose}>
      <div className="launcher-card" onClick={e => e.stopPropagation()}>
        <div className="launcher-head">
          <b>PinMeet Apps</b>
          <button onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {activeApp && <div className="launcher-notice">“{activeApp}” is open. Close it before opening another app.</div>}

        {!selected && GROUPS.map(group => (
          <section key={group}>
            <h4>{group}</h4>
            <div className="app-grid">
              {APP_CATALOG.filter(e => e.group === group).map(e => (
                <button key={e.kind} className="app-tile" onClick={() => choose(e)}>
                  <span className="app-emoji">{e.emoji}</span>
                  <b>{e.label}</b>
                  <small>{e.description}</small>
                </button>
              ))}
            </div>
          </section>
        ))}

        {selected && (
          <div className="launcher-form">
            <button className="back-link" onClick={() => setSelected(null)}><ArrowLeft size={14} /> All apps</button>
            <h3>{selected.emoji} {selected.label}</h3>
            <p className="yt-sync-note">{selected.description}</p>
            {selected.fields.map(f => (
              <div key={f.key}>
                <label>{f.label}</label>
                {f.multiline
                  ? <textarea value={values[f.key] ?? ''} placeholder={f.placeholder} onChange={e => setValues({ ...values, [f.key]: e.target.value })} />
                  : <input value={values[f.key] ?? ''} placeholder={f.placeholder} inputMode={f.numeric ? 'numeric' : undefined} onChange={e => setValues({ ...values, [f.key]: e.target.value })} />}
              </div>
            ))}
            {error && <div className="launcher-error">{error}</div>}
            <div className="launcher-actions">
              <button onClick={() => setSelected(null)}>Back</button>
              <button className="submit-button" disabled={!!activeApp} onClick={submit}>Open for everyone</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
