import { useId, useState, type FormEvent } from 'react';
import { BrollSourcesEditor } from '@/components/broll/BrollSourcesEditor';
import {
  AudioLines, Check, ExternalLink, Eye, EyeOff, Film, HardDrive,
  Image, ShieldAlert, TriangleAlert, type LucideIcon,
} from 'lucide-react';
import { useSettingsStore } from '@/stores/settingsStore';
import { secretFieldProps } from '@/lib/secretField';
import { builtInClientId } from '@/services/googleDrive';
import './settings-connections.css';

import { ASSEMBLYAI_OFFER_URL as REFERRAL_URL } from '@/lib/assemblyaiOffer';

interface ProviderKeyCardProps {
  name: string;
  /** Field label (default "<name> API key"). */
  fieldLabel?: string;
  icon: LucideIcon;
  description: string;
  dashboardUrl: string;
  savedKey: string;
  onSave: (key: string) => void;
  onRemove: () => void;
}

function ProviderKeyCard({
  name, icon: Icon, description, dashboardUrl, savedKey, onSave, onRemove, fieldLabel,
}: ProviderKeyCardProps) {
  const id = useId();
  const [draft, setDraft] = useState(savedKey);
  const [revealed, setRevealed] = useState(false);
  const [feedback, setFeedback] = useState('');
  const canSave = Boolean(draft.trim()) && draft.trim() !== savedKey;

  function saveKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    onSave(draft);
    setDraft(draft.trim());
    setRevealed(false);
    setFeedback(`${name} key saved. Connection not verified.`);
  }

  function removeKey() {
    onRemove();
    setDraft('');
    setRevealed(false);
    setFeedback(`${name} key removed from this browser.`);
  }

  return (
    <form className="settings-provider-card" aria-labelledby={`${id}-title`} onSubmit={saveKey}>
      <div className="settings-provider-header">
        <div className="settings-provider-identity">
          <Icon size={16} aria-hidden="true" className="settings-provider-glyph" />
          <h3 id={`${id}-title`} className="settings-provider-title">{name}</h3>
        </div>
        <span
          className={`settings-provider-status${savedKey ? ' settings-provider-status-saved' : ''}`}
          aria-label={`${name}: ${savedKey ? 'Key saved, not checked' : 'Not set up'}`}
        >
          {savedKey && <Check size={12} aria-hidden="true" />}
          {savedKey ? 'Key saved' : 'Not set up'}
        </span>
      </div>
      <p className="settings-provider-description" id={`${id}-description`}>{description}</p>
      <div className="settings-provider-field">
        <label className="settings-provider-label" htmlFor={`${id}-key`}>{fieldLabel ?? `${name} API key`}</label>
        <div
          className="settings-provider-input-group"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setRevealed(false);
          }}
        >
          <input
            id={`${id}-key`}
            className="settings-provider-input"
            {...secretFieldProps(revealed)}
            value={draft}
            onChange={(event) => { setDraft(event.target.value); setFeedback(''); }}
            placeholder="Paste your API key"
            aria-describedby={`${id}-description`}
          />
          <button
            className="settings-provider-reveal"
            type="button"
            aria-label={`${revealed ? 'Hide' : 'Show'} ${name} key`}
            aria-controls={`${id}-key`}
            onClick={() => setRevealed((value) => !value)}
          >
            {revealed ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          </button>
          <button
            className="settings-provider-save"
            type="submit"
            disabled={!canSave}
            aria-label={`Save ${name} key`}
          >
            Save
          </button>
        </div>
      </div>
      <div className="settings-provider-actions">
        {savedKey ? (
          <button
            className="settings-provider-remove"
            type="button"
            onClick={removeKey}
            aria-label={`Remove ${name} key`}
          >
            Remove key
          </button>
        ) : <span />}
        <a className="settings-provider-link" href={dashboardUrl} target="_blank" rel="noopener noreferrer">
          {name === 'Google Drive' ? 'Open Google Cloud' : `Get ${name} key`} <ExternalLink size={12} aria-hidden="true" />
        </a>
      </div>
      <p className="settings-provider-feedback" role="status" aria-live="polite" aria-atomic="true" aria-label={`${name} key update`}>
        {feedback}
      </p>
      {name === 'AssemblyAI' && (
        <div className="settings-provider-offer">
          <a className="settings-provider-link" href={REFERRAL_URL} target="_blank" rel="noopener noreferrer">
            AssemblyAI sign-up offer <ExternalLink size={12} aria-hidden="true" />
          </a>
          <span>A referral link; AssemblyAI’s terms apply.</span>
        </div>
      )}
    </form>
  );
}

export function SettingsConnections({ section }: { section: 'transcription' | 'footage' }) {
  const {
    assemblyaiKey, setAssemblyaiKey, clearAssemblyaiKey,
    pexelsKey, setPexelsKey, pixabayKey, setPixabayKey, googleClientId, setGoogleClientId,
  } = useSettingsStore();

  return (
    <div className="settings-connections-content">
      <header className="settings-connections-heading">
        <h2>{section === 'transcription' ? 'Transcription' : 'Stock footage'}</h2>
        <p>
          {section === 'transcription'
            ? 'Turn speech into text in the cloud instead of on this computer. Faster on slow computers.'
            : 'Find stock video for your clips. Either provider is enough.'}
        </p>
      </header>
      {section === 'transcription' ? (
        <>
          <ProviderKeyCard
            name="AssemblyAI"
            icon={AudioLines}
            description="Transcribe with AssemblyAI in the cloud. Audio is sent to AssemblyAI when you use this provider."
            dashboardUrl="https://www.assemblyai.com/dashboard/api-keys"
            savedKey={assemblyaiKey}
            onSave={setAssemblyaiKey}
            onRemove={clearAssemblyaiKey}
          />
          <p className="settings-connections-footnote">Without a key, speech is turned into text on this computer, or you can import an SRT subtitle file.</p>
        </>
      ) : (
        <div className="settings-connections-cards">
          <ProviderKeyCard
            name="Pexels"
            icon={Film}
            description="Search Pexels stock videos for optional B-roll."
            dashboardUrl="https://www.pexels.com/api/new/"
            savedKey={pexelsKey}
            onSave={setPexelsKey}
            onRemove={() => setPexelsKey('')}
          />
          <ProviderKeyCard
            name="Pixabay"
            icon={Image}
            description="Search Pixabay stock videos for optional B-roll."
            dashboardUrl="https://pixabay.com/api/docs/"
            savedKey={pixabayKey}
            onSave={setPixabayKey}
            onRemove={() => setPixabayKey('')}
          />
          <ProviderKeyCard
            name="Google Drive"
            fieldLabel="Google OAuth client ID"
            icon={HardDrive}
            description={`Import videos and B-roll from your Drive. Free: create a Google Cloud project, enable the Drive API, add an OAuth client ID of type "Web application" with ${location.origin} as an authorised JavaScript origin and ${location.origin}/google-auth.html as a redirect URI, then paste the ID here.${builtInClientId ? ' This site already has one; paste yours only to use your own.' : ''}`}
            dashboardUrl="https://console.cloud.google.com/apis/credentials"
            savedKey={googleClientId}
            onSave={setGoogleClientId}
            onRemove={() => setGoogleClientId('')}
          />
          <BrollSourcesEditor />
        </div>
      )}
    </div>
  );
}

export function SettingsPrivacy() {
  return (
    <div className="settings-privacy-content">
      <header className="settings-privacy-heading">
        <h2>Privacy &amp; storage</h2>
        <p>Where your keys are kept and what optional integrations send.</p>
      </header>
      <section className="settings-privacy-card">
        <div className="settings-privacy-card-heading">
          <HardDrive size={18} aria-hidden="true" />
          <h3>Stored in this browser</h3>
        </div>
        <p>
          API keys are stored <strong>unencrypted in localStorage</strong> for this site&apos;s origin
          and browser profile. They are not included in project files or backups.
        </p>
      </section>
      <section className="settings-privacy-card">
        <div className="settings-privacy-card-heading">
          <ShieldAlert size={18} aria-hidden="true" />
          <h3>Use a trusted environment</h3>
        </div>
        <p>
          People using this browser profile, and scripts running on this origin, can access saved keys.
          A public deployment does not automatically share your keys with every visitor.
        </p>
        <div className="settings-privacy-warning">
          <TriangleAlert size={17} aria-hidden="true" />
          <p>
            Only use trusted deployments and browser profiles. Avoid shared devices. If a key is
            exposed, remove it here and revoke it with its provider.
          </p>
        </div>
      </section>
      <section className="settings-privacy-card">
        <div className="settings-privacy-card-heading">
          <AudioLines size={18} aria-hidden="true" />
          <h3>What integrations send</h3>
        </div>
        <p>
          Optional AssemblyAI transcription sends audio to AssemblyAI. Pexels and Pixabay use their
          provider keys and search queries to retrieve footage; these integrations do not back up your project.
        </p>
      </section>
    </div>
  );
}
