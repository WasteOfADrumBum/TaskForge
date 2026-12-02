import { useEffect, useId, useRef, useState } from 'react';
import { Button, Input, Select } from '@onesmall/ui';
import {
  DEFAULT_OLLAMA_URL,
  LocalModelError,
  SUGGESTED_LOCAL_MODELS,
  listLocalModels,
  localProblemMessage,
  normalizeOllamaUrl,
  readOllamaUrl,
  saveOllamaUrl,
} from '../../utils/localOllama';

// Settings › AI provider › Local (KAN-86): set up Ollama on this computer so this browser can run
// drafts on it. Nothing here is sent to TaskForge's server except the chosen model's name.
const LocalModelSettings = ({
  model,
  onModel,
  busy,
  onBusy,
  onStatus,
  onError,
}: {
  model: string;
  onModel: (model: string) => void;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onStatus: (message: string) => void;
  onError: (message: string) => void;
}) => {
  const origin = window.location.origin;
  const [url, setUrl] = useState(readOllamaUrl);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const urlRef = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      mounted.current = false;
      pending.current?.abort();
    },
    [],
  );
  const ids = { url: useId(), urlHelp: useId(), urlError: useId(), model: useId() };

  const test = async () => {
    const normalized = normalizeOllamaUrl(url);
    if (!normalized) {
      setUrlError(
        `Use this computer’s address, such as ${DEFAULT_OLLAMA_URL} or http://localhost:11434.`,
      );
      urlRef.current?.focus();
      return;
    }
    setUrlError(null);
    setTesting(true);
    onBusy(true);
    onStatus('Testing. Your browser may ask whether this site can reach this computer; allow it.');
    const controller = new AbortController();
    pending.current = controller;
    // Long enough for a person to answer the browser's local-network permission prompt.
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 60_000);
    try {
      const found = await listLocalModels(normalized, controller.signal);
      if (!mounted.current) return;
      saveOllamaUrl(normalized);
      setModels(found);
      if (!found.includes(model)) onModel(found[0]);
      onStatus(`Connected to Ollama. ${found.length} models on this computer; choose one below.`);
    } catch (caught) {
      if (!mounted.current) return;
      setModels([]);
      onError(
        caught instanceof LocalModelError
          ? localProblemMessage(caught.problem, origin)
          : timedOut
            ? 'No answer from Ollama within a minute. If your browser asked for permission, allow it, then test again.'
            : localProblemMessage('not-running', origin),
      );
    } finally {
      clearTimeout(timer);
      if (mounted.current) setTesting(false);
      onBusy(false);
    }
  };

  return (
    <div className="os-mt-5">
      <h3 className="os-text-lg os-font-medium os-m-0">Set up Ollama on this computer</h3>
      <p className="os-mt-2 os-mb-2">
        Drafts run on your own computer with Ollama: free, with no AI company involved. Your browser
        passes each prompt from TaskForge to Ollama and sends the answer back for your review;
        TaskForge’s server never connects to your computer. Keep this page open while a draft runs.
      </p>
      <ol className="os-mt-2 os-mb-2">
        <li>
          Install Ollama.{' '}
          <a href="https://ollama.com/download" target="_blank" rel="noreferrer noopener">
            Open the Ollama download page
            <span className="os-sr-only"> (opens in a new tab)</span>
          </a>
        </li>
        <li>
          Download a model by running <code>ollama pull llama3.2</code> in a terminal. Other US-made
          models that suit a laptop:
          <ul className="os-mt-1 os-mb-1">
            {SUGGESTED_LOCAL_MODELS.map((entry) => (
              <li key={entry.name}>
                <code>{entry.name}</code>: {entry.note}
              </li>
            ))}
          </ul>
        </li>
        <li>
          Let this site reach Ollama by setting <code>OLLAMA_ORIGINS</code> to <code>{origin}</code>
          , then restart Ollama:
          <ul className="os-mt-1 os-mb-1">
            <li>
              Mac: run <code>launchctl setenv OLLAMA_ORIGINS &quot;{origin}&quot;</code>, then quit
              Ollama from the menu bar and open it again. Run that command again after you restart
              the Mac.
            </li>
            <li>
              Windows: run <code>setx OLLAMA_ORIGINS &quot;{origin}&quot;</code> in PowerShell (or
              add it under Edit environment variables for your account), then quit Ollama from the
              taskbar and start it again.
            </li>
            <li>
              Linux: run <code>sudo systemctl edit ollama.service</code>, add <code>[Service]</code>{' '}
              and <code>Environment=&quot;OLLAMA_ORIGINS={origin}&quot;</code>, then run{' '}
              <code>sudo systemctl daemon-reload</code> and{' '}
              <code>sudo systemctl restart ollama</code>.
            </li>
          </ul>
        </li>
        <li>
          Press Test connection. Chrome or Edge may ask whether this site can reach devices on your
          network; choose Allow. Safari and Brave may block it; Chrome, Edge or Firefox work best.
        </li>
      </ol>

      <div className="os-mt-4 os-flex os-flex-col os-gap-1">
        <label htmlFor={ids.url} className="os-font-medium">
          Ollama address
        </label>
        <Input
          id={ids.url}
          ref={urlRef}
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            setUrlError(null);
          }}
          aria-describedby={urlError ? `${ids.urlError} ${ids.urlHelp}` : ids.urlHelp}
          aria-invalid={Boolean(urlError)}
        />
        {urlError && (
          <p id={ids.urlError} role="alert" className="os-text-danger os-text-sm os-m-0">
            {urlError}
          </p>
        )}
        <p id={ids.urlHelp} className="os-text-sm os-text-muted os-m-0">
          Only this computer works here. Leave it as {DEFAULT_OLLAMA_URL} unless you changed
          Ollama’s port.
        </p>
      </div>

      <div className="os-mt-4 os-flex os-flex-wrap os-items-end os-gap-3">
        <Button
          type="button"
          variant="outline"
          loading={testing}
          loadingText="Testing…"
          disabled={busy}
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
            onChange={(event) => onModel(event.target.value)}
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
  );
};

export default LocalModelSettings;
