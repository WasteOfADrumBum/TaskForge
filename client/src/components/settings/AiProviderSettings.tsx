import { useId, useRef, useState, type FormEvent } from 'react';
import { Box, Button, chakra, Field, Heading, HStack, Input, Link, Text } from '@chakra-ui/react';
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
    <Box bg="bg.panel" borderWidth="1px" borderRadius="lg" p={6}>
      <Heading as="h2" size="lg">
        AI provider
      </Heading>
      <Text color="fg.muted" mt={1}>
        Run drafts can use simulation (canned output, no model), this site’s free hosted model when
        it has one, or a hosted model on your own Google Gemini key.
      </Text>
      <Text mt={4} fontWeight="medium">
        Your key: {saved ? 'saved for this tab' : 'not saved'}
      </Text>
      <chakra.form mt={4} onSubmit={save} noValidate>
        <Field.Root invalid={!!error}>
          <Field.Label htmlFor={inputId}>Your Google Gemini API key</Field.Label>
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
          <Field.HelperText id={helpId}>
            Kept only in this browser tab (a duplicated tab gets a copy) and removed when you sign
            out or close the tab. It is sent only with a hosted draft you run, and TaskForge never
            stores it. Get a free key at{' '}
            <Link
              href="https://aistudio.google.com/apikey"
              color="accent.teal"
              textDecoration="underline"
              target="_blank"
              rel="noreferrer"
            >
              Google AI Studio (opens in a new tab)
            </Link>
            .
          </Field.HelperText>
          {error && (
            <Field.ErrorText id={errorId} role="alert">
              {error}
            </Field.ErrorText>
          )}
        </Field.Root>
        <HStack gap={3} mt={4} flexWrap="wrap">
          <Button type="submit" colorPalette="teal" disabled={!value.trim()}>
            Save key for this tab
          </Button>
          {saved && (
            <Button type="button" variant="outline" onClick={remove}>
              Remove key
            </Button>
          )}
        </HStack>
      </chakra.form>
      <Text role="status" aria-live="polite" mt={3}>
        {status}
      </Text>
      <Text color="fg.muted" mt={2}>
        {HOSTED_DATA_NOTICE}
      </Text>
    </Box>
  );
};

export default AiProviderSettings;
