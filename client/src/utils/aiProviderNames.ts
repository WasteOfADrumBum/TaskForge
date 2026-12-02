// Which company wrote a recorded hosted draft, from the run's stored result (KAN-85). Shared by
// the run page and the approval panel so a reviewer always sees the real provider.
const HOSTED_NAMES: Record<string, string> = {
  gemini: 'Google Gemini API',
  anthropic: 'Anthropic Claude',
  openai: 'OpenAI ChatGPT',
  xai: 'xAI Grok',
  meta: 'Meta Muse',
};
export const hostedProviderName = (result: unknown) => {
  const provider =
    result && typeof result === 'object' ? (result as { provider?: unknown }).provider : undefined;
  return (typeof provider === 'string' && HOSTED_NAMES[provider]) || HOSTED_NAMES.gemini;
};
