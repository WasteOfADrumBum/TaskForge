import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button, Input, Select } from '@onesmall/ui';
import {
  deleteAiKey,
  getAiSettings,
  saveAiKey,
  setAiChoice,
  testAiConnection,
  type AiChoice,
  type AiSettings,
  type KeyedProvider,
} from '../../api/aiSettings';
import { useAppSelector } from '../../redux/hooks/typedHooks';
import {
  HOSTED_DATA_NOTICE,
  TAB_KEY_PATTERN,
  clearTabKey,
  readTabKey,
  saveTabKey,
} from '../../utils/providerKey';
import { SessionExpiredError } from '../../utils/session';
import { PROVIDER_GUIDES, dataNotice, guideFor } from './aiProviders';
import LocalModelSettings from './LocalModelSettings';

const KEYED = new Set<AiChoice>(PROVIDER_GUIDES.map((guide) => guide.id));
const isKeyed = (choice: AiChoice): choice is KeyedProvider => KEYED.has(choice);

// Settings › AI provider (KAN-85): choose what runs hosted drafts, add a key, test it, pick a
// model. A saved key is encrypted on the server and never shown again; a tab-only key stays in
// this browser tab.
const AiProviderSettings = () => {
  const token = useAppSelector((state) => state.auth.token);
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [choice, setChoice] = useState<AiChoice>('simulation');
  const [model, setModel] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [keyInput, setKeyInput] = useState('');
  const [tabKey, setTabKey] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  // A problem with the key field itself, tied to that field for screen readers.
  const [keyError, setKeyError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<null | 'save' | 'tab' | 'test' | 'delete' | 'choose'>(null);
  const keyRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // The provider on screen now. A slow request for another provider must not land on this one.
  const choiceRef = useRef<AiChoice>('simulation');
  const ids = {
    key: useId(),
    keyHelp: useId(),
    keyError: useId(),
    model: useId(),
    choice: useId(),
  };

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    getAiSettings(token, controller.signal)
      .then((loaded) => {
        setSettings(loaded);
        choiceRef.current = loaded.selected.provider;
        setChoice(loaded.selected.provider);
        setModel(loaded.selected.model ?? '');
        if (isKeyed(loaded.selected.provider)) setTabKey(readTabKey(loaded.selected.provider));
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || caught instanceof SessionExpiredError) return;
        setError('AI settings could not be loaded. Refresh to try again.');
      });
    return () => controller.abort();
  }, [token]);

  if (!token) return null;
  const saved = isKeyed(choice) ? settings?.savedKeys.find((key) => key.provider === choice) : null;
  const guide = isKeyed(choice) ? guideFor(choice) : null;
  const hasKey = Boolean(saved || tabKey);
  const say = (message: string) => {
    setError(null);
    setKeyError(null);
    setStatus(message);
  };
  const fail = (caught: unknown, fallback: string) => {
    if (caught instanceof SessionExpiredError) return;
    setStatus('');
    setError(caught instanceof Error ? caught.message : fallback);
  };
  const stillOn = (provider: AiChoice) => choiceRef.current === provider;

  const pick = (next: AiChoice) => {
    choiceRef.current = next;
    setConfirmDelete(false);
    setKeyError(null);
    setChoice(next);
    setModels([]);
    setModel(next === settings?.selected.provider ? (settings.selected.model ?? '') : '');
    setKeyInput('');
    setTabKey(isKeyed(next) ? readTabKey(next) : null);
    setStatus('');
    setError(null);
  };

  const storeKey = async (event: FormEvent, where: 'save' | 'tab') => {
    event.preventDefault();
    if (!isKeyed(choice)) return;
    const key = keyInput.trim();
    if (!TAB_KEY_PATTERN.test(key)) {
      setStatus('');
      setError(null);
      setKeyError(
        `That does not look like a ${guideFor(choice).name} API key. Paste the whole key.`,
      );
      keyRef.current?.focus();
      return;
    }
    const provider = choice;
    setBusy(where);
    try {
      if (where === 'save') {
        const result = await saveAiKey(token, provider, key);
        clearTabKey(provider);
        setSettings(
          (current) =>
            current && {
              ...current,
              savedKeys: [
                ...current.savedKeys.filter((entry) => entry.provider !== provider),
                { provider, last4: result.last4, savedAt: new Date().toISOString() },
              ],
            },
        );
        if (!stillOn(provider)) return;
        setTabKey(null);
        say('Key saved and encrypted. Test the connection to choose a model.');
      } else {
        if (!saveTabKey(provider, key)) {
          setError(
            'This browser blocked tab storage, so the key could not be kept. Nothing was saved.',
          );
          return;
        }
        if (!stillOn(provider)) return;
        setTabKey(key);
        say('Key kept for this tab only. Test the connection to choose a model.');
      }
      setKeyInput('');
      // The buttons that were pressed are now disabled, so move focus to the key field.
      keyRef.current?.focus();
    } catch (caught) {
      fail(caught, 'Unable to save the key');
    } finally {
      setBusy(null);
    }
  };

  const askDelete = () => {
    setConfirmDelete(true);
    // Wait for the confirmation to render before moving focus to it.
    setTimeout(() => confirmRef.current?.focus(), 0);
  };
  const removeKey = async () => {
    if (!isKeyed(choice)) return;
    const provider = choice;
    setConfirmDelete(false);
    setBusy('delete');
    try {
      if (saved) await deleteAiKey(token, provider);
      clearTabKey(provider);
      setSettings(
        (current) =>
          current && {
            ...current,
            savedKeys: current.savedKeys.filter((entry) => entry.provider !== provider),
          },
      );
      if (!stillOn(provider)) return;
      setTabKey(null);
      setModels([]);
      say(`${guideFor(provider).name} key deleted.`);
      // The Delete button is gone now, so move focus to the key field.
      keyRef.current?.focus();
    } catch (caught) {
      fail(caught, 'Unable to delete the key');
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    if (!isKeyed(choice)) return;
    const provider = choice;
    setBusy('test');
    try {
      const result = await testAiConnection(token, provider, tabKey ?? undefined);
      if (!stillOn(provider)) return;
      if (result.ok) {
        setModels(result.models);
        if (!result.models.includes(model)) setModel(result.models[0] ?? '');
        say(
          result.models.length
            ? `Connected. ${result.models.length} models available; choose one below.`
            : 'Connected, but this key has no chat models available.',
        );
      } else {
        setModels([]);
        setStatus('');
        setError(result.message);
      }
    } catch (caught) {
      fail(caught, 'Unable to test the connection');
    } finally {
      setBusy(null);
    }
  };

  const use = async () => {
    setBusy('choose');
    try {
      const result = await setAiChoice(
        token,
        choice,
        isKeyed(choice) || choice === 'local' ? model : undefined,
      );
      setSettings((current) => current && { ...current, selected: result.selected });
      say(
        isKeyed(choice)
          ? `Hosted drafts will use ${guideFor(choice).name} (${model}).`
          : choice === 'local'
            ? `Drafts will use ${model} on this computer through Ollama.`
            : choice === 'free'
              ? 'Hosted drafts will use this site’s free model.'
              : 'Drafts will use simulation only.',
      );
    } catch (caught) {
      fail(caught, 'Unable to save your choice');
    } finally {
      setBusy(null);
    }
  };

  const current = settings?.selected;
  const withModel = isKeyed(choice) || choice === 'local';
  const unchanged =
    current?.provider === choice && (current.model ?? '') === (withModel ? model : '');
  const canUse =
    choice === 'local' ? Boolean(model) : !isKeyed(choice) || (hasKey && Boolean(model));

  return (
    <div className="tf-panel os-p-6">
      <h2 className="tf-h2 os-m-0">AI provider</h2>
      <p className="os-text-muted os-mt-1 os-mb-4">
        Choose what writes your run drafts. Simulation needs nothing; a local model runs free on
        your own computer; the others use a key from that company, billed to you.
      </p>
      <div className="os-flex os-flex-col os-gap-2">
        <label id={ids.choice} htmlFor={ids.choice + '-select'} className="os-font-medium">
          AI for drafts
        </label>
        <Select
          id={ids.choice + '-select'}
          value={choice}
          disabled={!settings || busy !== null}
          onChange={(event) => pick(event.target.value as AiChoice)}
        >
          <option value="simulation">Simulation only (no model, no key)</option>
          {(settings?.freeAvailable || choice === 'free') && (
            <option value="free" disabled={!settings?.freeAvailable}>
              This site’s free model (Gemini){settings?.freeAvailable ? '' : ' — not available now'}
            </option>
          )}
          <option value="local">Local model on your computer (Ollama), free</option>
          {PROVIDER_GUIDES.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name} ({entry.company}) — your key
            </option>
          ))}
        </Select>
        {current && (
          <p className="os-text-sm os-text-muted os-m-0">
            In use now:{' '}
            {isKeyed(current.provider)
              ? `${guideFor(current.provider).name}${current.model ? ` (${current.model})` : ''}`
              : current.provider === 'local'
                ? `${current.model ?? 'a local model'} on this computer`
                : current.provider === 'free'
                  ? 'this site’s free model'
                  : 'simulation only'}
          </p>
        )}
      </div>

      {guide && (
        <div className="os-mt-5">
          <h3 className="os-text-lg os-font-medium os-m-0">Set up {guide.name}</h3>
          <ol className="os-mt-2 os-mb-2">
            {guide.steps.map((step, index) => (
              <li key={step}>
                {index === 0 ? (
                  <>
                    {step}{' '}
                    <a href={guide.keyUrl} target="_blank" rel="noreferrer noopener">
                      Open {guide.keyPage}
                      <span className="os-sr-only"> (opens in a new tab)</span>
                    </a>
                  </>
                ) : (
                  step
                )}
              </li>
            ))}
          </ol>
          <p className="os-text-sm os-text-muted os-m-0">{guide.cost}</p>
          <p className="os-text-sm os-text-muted os-mt-1 os-mb-0">{dataNotice(guide.id)}</p>

          <p className="os-mt-4 os-mb-0 os-font-medium">
            Your key:{' '}
            {saved?.unreadable
              ? `saved, ending in ${saved.last4}, but it can no longer be opened. Save it again.`
              : saved
                ? `saved, ending in ${saved.last4}`
                : tabKey
                  ? 'kept for this tab only'
                  : 'not added'}
          </p>
          <form className="os-mt-2" onSubmit={(event) => void storeKey(event, 'save')} noValidate>
            <label htmlFor={ids.key} className="os-font-medium">
              {guide.name} API key
            </label>
            <Input
              id={ids.key}
              ref={keyRef}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={keyInput}
              onChange={(event) => {
                setKeyInput(event.target.value);
                setKeyError(null);
              }}
              aria-describedby={keyError ? `${ids.keyError} ${ids.keyHelp}` : ids.keyHelp}
              aria-invalid={Boolean(keyError)}
            />
            {keyError && (
              <p
                id={ids.keyError}
                role="alert"
                className="os-text-danger os-text-sm os-mt-1 os-mb-0"
              >
                {keyError}
              </p>
            )}
            <p id={ids.keyHelp} className="os-text-sm os-text-muted os-mt-1 os-mb-2">
              {settings?.canSaveKeys
                ? 'Save encrypts the key on the server, so it works on any device you sign in on. This tab only keeps it in this browser tab until you close it.'
                : 'This site cannot save keys right now, so the key is kept only in this browser tab until you close it.'}
            </p>
            <div className="os-flex os-flex-wrap os-gap-2">
              {settings?.canSaveKeys && (
                <Button
                  type="submit"
                  loading={busy === 'save'}
                  disabled={!keyInput.trim() || busy !== null}
                >
                  Save key (encrypted)
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                loading={busy === 'tab'}
                disabled={!keyInput.trim() || busy !== null}
                onClick={(event) => void storeKey(event, 'tab')}
              >
                Use for this tab only
              </Button>
              {hasKey && (
                <Button
                  type="button"
                  variant="outline"
                  color="danger"
                  loading={busy === 'delete'}
                  disabled={busy !== null || confirmDelete}
                  onClick={askDelete}
                >
                  Delete key
                </Button>
              )}
            </div>
            {confirmDelete && (
              <div className="os-mt-3 os-flex os-flex-wrap os-items-center os-gap-2">
                <p className="os-m-0">
                  Delete your {guide.name} key? This cannot be undone; you would paste it again to
                  use it.
                </p>
                <Button
                  ref={confirmRef}
                  type="button"
                  color="danger"
                  onClick={() => void removeKey()}
                >
                  Yes, delete it
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setConfirmDelete(false);
                    keyRef.current?.focus();
                  }}
                >
                  Keep it
                </Button>
              </div>
            )}
          </form>

          <div className="os-mt-4 os-flex os-flex-wrap os-items-end os-gap-3">
            <Button
              type="button"
              variant="outline"
              loading={busy === 'test'}
              loadingText="Testing…"
              disabled={!hasKey || busy !== null}
              onClick={() => void test()}
            >
              Test connection
            </Button>
            <div className="os-flex os-flex-col os-gap-1">
              <label htmlFor={ids.model} className="os-font-medium">
                Model
              </label>
              <Select
                id={ids.model}
                value={model}
                disabled={!models.length && !model}
                onChange={(event) => setModel(event.target.value)}
              >
                {!model && <option value="">Test the connection to list models</option>}
                {model && !models.includes(model) && <option value={model}>{model}</option>}
                {models.map((entry) => (
                  <option key={entry} value={entry}>
                    {entry}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </div>
      )}
      {choice === 'local' && (
        <LocalModelSettings
          model={model}
          onModel={setModel}
          busy={busy !== null}
          onBusy={(testing) => setBusy(testing ? 'test' : null)}
          onStatus={say}
          onError={(message) => {
            setStatus('');
            // Clear first, so the same message is announced again on a second failure.
            setError(null);
            setTimeout(() => setError(message), 50);
          }}
        />
      )}
      {choice === 'free' && (
        <p className="os-text-sm os-text-muted os-mt-4 os-mb-0">{HOSTED_DATA_NOTICE}</p>
      )}

      <div className="os-mt-5">
        <Button
          type="button"
          loading={busy === 'choose'}
          disabled={!settings || !canUse || unchanged || busy !== null}
          onClick={() => void use()}
        >
          Use this for drafts
        </Button>
      </div>
      <p role="status" aria-live="polite" className="os-mt-3 os-mb-0">
        {status}
      </p>
      <p role="alert" className="os-text-danger os-mt-2 os-mb-0">
        {error}
      </p>
    </div>
  );
};

export default AiProviderSettings;
