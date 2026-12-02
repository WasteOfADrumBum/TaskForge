import { useId, useRef, useState, type FormEvent } from 'react';
import { Button, Input } from '@onesmall/ui';
import {
  HOSTED_DATA_NOTICE,
  clearProviderKey,
  isProviderKeyShape,
  readProviderKey,
  saveProviderKey,
} from '../../utils/providerKey';

// Free mode settings (KAN-83): a visitor's own Google Gemini key for hosted drafts. The key
// stays in this tab's sessionStorage only and is never shown again after saving.
const AiProviderSettings = () => {
  const [saved, setSaved] = useState(() => readProviderKey() !== null);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const helpId = useId();
  const errorId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const save = (event: FormEvent) => {
    event.preventDefault();
    const key = value.trim();
    if (!isProviderKeyShape(key)) {
      setError('That does not look like an API key. Paste the whole key from Google AI Studio.');
      setStatus('');
      inputRef.current?.focus();
      return;
    }
    if (!saveProviderKey(key)) {
      setError(
        'This browser blocked tab storage, so the key could not be kept. Nothing was saved.',
      );
      setStatus('');
      return;
    }
    setValue('');
    setError(null);
    setSaved(true);
    setStatus('Key saved for this tab. Hosted drafts will use it.');
  };
  const remove = () => {
    clearProviderKey();
    setSaved(false);
    setError(null);
    setStatus('Key removed. Hosted drafts will use this site’s free tier, if it has one.');
  };

  return (
    <div className="tf-panel os-p-6">
      <h2 className="tf-h2 os-m-0">AI provider</h2>
      <p className="os-text-muted os-mt-1 os-mb-0">
        Run drafts can use simulation (canned output, no model), this site’s free hosted model when
        it has one, or a hosted model on your own Google Gemini key.
      </p>
      <p className="os-mt-4 os-mb-0 os-font-medium">
        Your key: {saved ? 'saved for this tab' : 'not saved'}
      </p>
      <form className="os-mt-4" onSubmit={save} noValidate>
        <label htmlFor={inputId} className="os-font-medium os-inline-block os-mb-1">
          Your Google Gemini API key
        </label>
        <Input
          id={inputId}
          ref={inputRef}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          aria-describedby={error ? `${helpId} ${errorId}` : helpId}
          aria-invalid={error ? true : undefined}
        />
        <p id={helpId} className="os-text-sm os-text-muted os-mt-1 os-mb-0">
          Kept only in this browser tab (a duplicated tab gets a copy) and removed when you sign out
          or close the tab. It is sent only with a hosted draft you run, and TaskForge never stores
          it. Get a free key at{' '}
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
            Google AI Studio (opens in a new tab)
          </a>
          .
        </p>
        {error && (
          <p id={errorId} role="alert" className="os-text-danger os-mt-1 os-mb-0">
            {error}
          </p>
        )}
        <div className="os-flex os-flex-wrap os-items-center os-gap-3 os-mt-4">
          <Button type="submit" color="primary" disabled={!value.trim()}>
            Save key for this tab
          </Button>
          {saved && (
            <Button type="button" variant="outline" onClick={remove}>
              Remove key
            </Button>
          )}
        </div>
      </form>
      <p role="status" aria-live="polite" className="os-mt-3 os-mb-0">
        {status}
      </p>
      <p className="os-text-muted os-mt-2 os-mb-0">{HOSTED_DATA_NOTICE}</p>
    </div>
  );
};

export default AiProviderSettings;
