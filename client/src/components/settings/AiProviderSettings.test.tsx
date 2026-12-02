import { ChakraProvider } from '@chakra-ui/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { system } from '../../assets/theme/theme';
import { readProviderKey } from '../../utils/providerKey';
import AiProviderSettings from './AiProviderSettings';

const key = 'test-provider-key-0123456789abcdef';
const show = () =>
  render(
    <ChakraProvider value={system}>
      <AiProviderSettings />
    </ChakraProvider>,
  );
afterEach(() => sessionStorage.clear());

it('saves a key for this tab through a labelled password field and announces it', async () => {
  const user = userEvent.setup();
  show();
  expect(screen.getByRole('heading', { level: 2, name: 'AI provider' })).toBeInTheDocument();
  expect(screen.getByText('Your key: not saved')).toBeInTheDocument();
  const input = screen.getByLabelText('Your Google Gemini API key');
  expect(input).toHaveAttribute('type', 'password');
  expect(input).toHaveAttribute('autocomplete', 'off');
  expect(input).toHaveAccessibleDescription(/only in this browser tab/);
  expect(screen.getByRole('button', { name: 'Save key for this tab' })).toBeDisabled();
  await user.type(input, key);
  await user.click(screen.getByRole('button', { name: 'Save key for this tab' }));
  expect(readProviderKey()).toBe(key);
  expect(input).toHaveValue('');
  expect(screen.getByText('Your key: saved for this tab')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Key saved for this tab');
  expect(document.body.textContent).not.toContain(key);
});

it('explains an invalid key in an error tied to the field and saves nothing', async () => {
  const user = userEvent.setup();
  show();
  const input = screen.getByLabelText('Your Google Gemini API key');
  await user.type(input, 'not a key');
  await user.click(screen.getByRole('button', { name: 'Save key for this tab' }));
  expect(readProviderKey()).toBeNull();
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription(/does not look like an API key/);
  expect(screen.getByRole('alert')).toHaveTextContent(/does not look like an API key/);
  expect(input).toHaveFocus();
});

it('removes a saved key', async () => {
  sessionStorage.setItem('taskforge.aiProviderKey', key);
  const user = userEvent.setup();
  show();
  expect(screen.getByText('Your key: saved for this tab')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Remove key' }));
  expect(readProviderKey()).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('Key removed');
  expect(screen.queryByRole('button', { name: 'Remove key' })).not.toBeInTheDocument();
});

it('opens the key page in a new tab and says so, and warns about free-tier data use', () => {
  show();
  const link = screen.getByRole('link', { name: /Google AI Studio \(opens in a new tab\)/ });
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noreferrer');
  expect(screen.getByText(/may use that content to improve its products/)).toBeInTheDocument();
});
