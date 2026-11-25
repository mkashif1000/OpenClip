import { useEffect, useState } from 'react';
import { FACE_MODEL, OBJECT_MODEL, SOUND_MODEL, SPEECH_MODEL, VISION_MODEL, translationModel, voiceModel, onModelsChanged, storedTranslationPairs } from '@/services/modelManager';
import { VOICES, storedVoices } from '@/services/ttsService';
import { pairLabel } from '@/services/translationService';
import { ModelRow } from './ModelControls';

/**
 * Settings → AI models: everything OpenClip can download, what each is for,
 * how big it is, and whether it's on this computer. Download and delete
 * are always the user's choice.
 */
export function ModelsPanel() {
  const [pairs, setPairs] = useState<string[]>([]);
  const [voices, setVoices] = useState<string[]>([]);
  useEffect(() => {
    const load = () => {
      void storedTranslationPairs().then(setPairs).catch(() => setPairs([]));
      void storedVoices().then(setVoices).catch(() => setVoices([]));
    };
    load();
    return onModelsChanged(load);
  }, []);

  return (
    <div className="models-panel">
      <header>
        <h2>AI models</h2>
        <p>
          These run on this computer. Nothing downloads until you click Download, and you can delete a model any time
          to free space. Features that need a model ask for it first.
        </p>
      </header>

      <ul className="models-list">
        <ModelRow model={SPEECH_MODEL} />
        <ModelRow model={FACE_MODEL} />
        <ModelRow model={SOUND_MODEL} />
        {pairs.map((pair) => <ModelRow key={pair} model={translationModel(pair, pairLabel(pair))} />)}
      </ul>

      <h3 className="models-subhead">Heavy, optional</h3>
      <ul className="models-list">
        <ModelRow model={OBJECT_MODEL} />
        <ModelRow model={VISION_MODEL} />
        {VOICES.filter((v) => voices.includes(v.id)).map((v) => <ModelRow key={v.id} model={voiceModel(v.id, v.name, v.sizeMB)} />)}
      </ul>
      {voices.length === 0 && (
        <p className="models-note">Voices (about 60 MB each) are added from Edit → Text → Voice-over, or for dubbing in Export → Caption language.</p>
      )}
      {pairs.length === 0 && (
        <p className="models-note">Translation models are added one language at a time from Export → Caption language → Translate.</p>
      )}

      <div className="models-note">
        <p><strong>Also downloaded by your browser, as normal web files:</strong></p>
        <ul>
          <li>AI runtime (11–26 MB), the first time a speech or translation model is used.</li>
          <li>Video engine, ffmpeg (about 31 MB), the first time you import or export a video.</li>
        </ul>
        <p>Your browser keeps these in its regular cache, which a web page can’t delete. Clearing this site’s data in your browser settings removes them.</p>
      </div>
    </div>
  );
}
