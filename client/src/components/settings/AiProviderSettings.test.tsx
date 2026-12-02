import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Provider as UiProvider } from '../ui/provider';
import { store } from '../../redux/store';
import { clearAuth, setToken } from '../../redux/slices/authSlice';
import { readTabKey } from '../../utils/providerKey';
import * as api from '../../api/aiSettings';
import AiProviderSettings from './AiProviderSettings';

vi.mock('../../api/aiSettings', () => ({
  getAiSettings: vi.fn(),
  setAiChoice: vi.fn(),
  saveAiKey: vi.fn(),
  deleteAiKey: vi.fn(),
  testAiConnection: vi.fn(),
}));

const key = 'sk-test-provider-key-0123456789abcd';
const settings = (overrides: Partial<api.AiSettings> = {}): api.AiSettings => ({
  selected: { provider: 'simulation' },
  savedKeys: [],
  canSaveKeys: true,
  freeAvailable: true,
  ...overrides,
});
const show = () =>
  render(
    <Provider store={store}>
      <UiProvider>
        <AiProviderSettings />
      </UiProvider>
    </Provider>,
  );
const choose = async (label: RegExp) => {
  const select = await screen.findByRole('combobox', { name: 'AI for drafts' });
  await waitFor(() => expect(select).toBeEnabled());
  const option = within(select).getByRole('option', { name: label }) as HTMLOptionElement;
  await userEvent.selectOptions(select, option.value);
};

beforeEach(() => store.dispatch(setToken('header.e30.sig')));
afterEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  store.dispatch(clearAuth());
});

describe('AI provider settings', () => {
  it('offers simulation, the free model, a local model and the five US providers, and nothing else', async () => {
    vi.mocked(api.getAiSettings).mockResolvedValue(settings());
    show();
    const select = await screen.findByRole('combobox', { name: 'AI for drafts' });
    await waitFor(() => expect(select).toBeEnabled());
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual([
      'Simulation only (no model, no key)',
      'This site’s free model (Gemini)',
      'Local model on your computer (Ollama), free',
      'Claude (Anthropic) — your key',
      'ChatGPT (OpenAI) — your key',
      'Gemini (Google) — your key',
      'Grok (xAI) — your key',
      'Muse (Meta) — your key',
    ]);
  });

  it('walks through setup: steps, encrypted save, test, model, use', async () => {
    vi.mocked(api.getAiSettings).mockResolvedValue(settings());
    vi.mocked(api.saveAiKey).mockResolvedValue({ provider: 'anthropic', last4: 'abcd' });
    vi.mocked(api.testAiConnection).mockResolvedValue({
      ok: true,
      models: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
    });
    vi.mocked(api.setAiChoice).mockResolvedValue({
      selected: { provider: 'anthropic', model: 'claude-sonnet-5-5' },
    });
    show();
    await choose(/Claude/);
    expect(screen.getByRole('heading', { level: 3, name: 'Set up Claude' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Open Claude Console API keys/ });
    expect(link).toHaveAttribute('href', 'https://console.anthropic.com/settings/keys');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveTextContent('(opens in a new tab)');
    expect(screen.getByText(/send this task’s text.*to Anthropic/)).toBeInTheDocument();

    const input = screen.getByLabelText('Claude API key');
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('autocomplete', 'off');
    await userEvent.type(input, key);
    await userEvent.click(screen.getByRole('button', { name: 'Save key (encrypted)' }));
    expect(api.saveAiKey).toHaveBeenCalledWith('header.e30.sig', 'anthropic', key);
    expect(await screen.findByText('Your key: saved, ending in abcd')).toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(document.body.textContent).not.toContain(key);

    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(api.testAiConnection).toHaveBeenCalledWith('header.e30.sig', 'anthropic', undefined);
    expect(await screen.findByRole('status')).toHaveTextContent('2 models available');
    await userEvent.selectOptions(screen.getByLabelText('Model'), 'claude-sonnet-5-5');
    await userEvent.click(screen.getByRole('button', { name: 'Use this for drafts' }));
    expect(api.setAiChoice).toHaveBeenCalledWith(
      'header.e30.sig',
      'anthropic',
      'claude-sonnet-5-5',
    );
    expect(await screen.findByText('In use now: Claude (claude-sonnet-5-5)')).toBeInTheDocument();
  });

  it('keeps a key for this tab only and tests that key', async () => {
    vi.mocked(api.getAiSettings).mockResolvedValue(settings({ canSaveKeys: false }));
    vi.mocked(api.testAiConnection).mockResolvedValue({
      ok: false,
      code: 'KEY_REJECTED',
      message: 'The provider rejected this key. Check it was copied whole and is active.',
    });
    show();
    await choose(/Grok/);
    expect(screen.queryByRole('button', { name: 'Save key (encrypted)' })).not.toBeInTheDocument();
    expect(screen.getByText(/cannot save keys right now/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Grok API key'), key);
    await userEvent.click(screen.getByRole('button', { name: 'Use for this tab only' }));
    expect(readTabKey('xai')).toBe(key);
    expect(api.saveAiKey).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(api.testAiConnection).toHaveBeenCalledWith('header.e30.sig', 'xai', key);
    expect(await screen.findByRole('alert')).toHaveTextContent('rejected this key');
    expect(screen.getByRole('button', { name: 'Use this for drafts' })).toBeDisabled();
  });

  it('explains a malformed key and keeps nothing', async () => {
    vi.mocked(api.getAiSettings).mockResolvedValue(settings());
    show();
    await choose(/ChatGPT/);
    const input = screen.getByLabelText('ChatGPT API key');
    await userEvent.type(input, 'not a key');
    await userEvent.click(screen.getByRole('button', { name: 'Save key (encrypted)' }));
    expect(input).toHaveAccessibleDescription(/does not look like a ChatGPT API key/);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveFocus();
    // Typing again clears the field's error.
    await userEvent.type(input, 'x');
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect(api.saveAiKey).not.toHaveBeenCalled();
  });

  it('deletes a saved key', async () => {
    vi.mocked(api.getAiSettings).mockResolvedValue(
      settings({
        selected: { provider: 'meta', model: 'muse-spark-1.3' },
        savedKeys: [{ provider: 'meta', last4: 'wxyz', savedAt: '2026-12-02T00:00:00Z' }],
      }),
    );
    vi.mocked(api.deleteAiKey).mockResolvedValue({ message: 'Deleted' });
    show();
    expect(await screen.findByText('Your key: saved, ending in wxyz')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete key' }));
    // Deleting asks first, with focus on the confirmation.
    expect(api.deleteAiKey).not.toHaveBeenCalled();
    const confirm = await screen.findByRole('button', { name: 'Yes, delete it' });
    await waitFor(() => expect(confirm).toHaveFocus());
    await userEvent.click(confirm);
    expect(api.deleteAiKey).toHaveBeenCalledWith('header.e30.sig', 'meta');
    expect(await screen.findByText('Your key: not added')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Muse key deleted.');
    // The Delete button is gone, so focus moves to the key field rather than the page.
    expect(screen.getByLabelText('Muse API key')).toHaveFocus();
  });

  it('says when a saved key can no longer be opened', async () => {
    vi.mocked(api.getAiSettings).mockResolvedValue(
      settings({
        selected: { provider: 'xai', model: 'grok-4' },
        savedKeys: [
          { provider: 'xai', last4: 'abcd', savedAt: '2026-12-02T00:00:00Z', unreadable: true },
        ],
      }),
    );
    show();
    expect(
      await screen.findByText(/can no longer be opened\. Save it again\./),
    ).toBeInTheDocument();
  });

  it('keeps the provider fixed while a test is running', async () => {
    vi.mocked(api.getAiSettings).mockResolvedValue(
      settings({
        selected: { provider: 'openai', model: 'gpt-a' },
        savedKeys: [{ provider: 'openai', last4: 'abcd', savedAt: '2026-12-02T00:00:00Z' }],
      }),
    );
    let finish: (value: { ok: true; models: string[] }) => void = () => {};
    vi.mocked(api.testAiConnection).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Test connection' }));
    expect(screen.getByLabelText('AI for drafts')).toBeDisabled();
    finish({ ok: true, models: ['gpt-a'] });
    await waitFor(() => expect(screen.getByLabelText('AI for drafts')).toBeEnabled());
  });

  it('sets up a local Ollama model: steps, connection test, clear errors and saving', async () => {
    vi.mocked(api.getAiSettings).mockResolvedValue(settings());
    vi.mocked(api.setAiChoice).mockResolvedValue({
      selected: { provider: 'local', model: 'llama3.2:latest' },
    });
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ models: [{ name: 'llama3.2:latest' }] }), {
          headers: { 'content-type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetch);
    show();
    await choose(/Local model on your computer/);
    expect(screen.getAllByText(/OLLAMA_ORIGINS/, { selector: 'code' }).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(window.location.origin, { selector: 'code' }).length,
    ).toBeGreaterThan(0);
    // A first test while Ollama is stopped says so.
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText(/Ollama is not answering on this computer/)).toBeInTheDocument();
    // Another machine's address is refused before any request.
    const address = screen.getByLabelText('Ollama address');
    await userEvent.clear(address);
    await userEvent.type(address, 'http://192.168.1.9:11434');
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(address).toHaveAccessibleDescription(/Use this computer’s address/);
    expect(address).toHaveFocus();
    await userEvent.clear(address);
    await userEvent.type(address, 'http://127.0.0.1:11434');
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Connected to Ollama');
    expect(screen.getByLabelText('Model')).toHaveValue('llama3.2:latest');
    await userEvent.click(screen.getByRole('button', { name: 'Use this for drafts' }));
    expect(api.setAiChoice).toHaveBeenCalledWith('header.e30.sig', 'local', 'llama3.2:latest');
    expect(
      await screen.findByText('In use now: llama3.2:latest on this computer'),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
