import type { KeyedProvider } from '../../api/aiSettings';

// What each bring-your-own-key provider needs, in plain steps (KAN-85). US companies only.
export interface ProviderGuide {
  id: KeyedProvider;
  name: string;
  company: string;
  keyUrl: string;
  keyPage: string;
  steps: string[];
  cost: string;
}

export const PROVIDER_GUIDES: ProviderGuide[] = [
  {
    id: 'anthropic',
    name: 'Claude',
    company: 'Anthropic',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyPage: 'Claude Console API keys',
    steps: [
      'Sign in to the Claude Console and add a payment method or credits.',
      'Open API keys and choose Create key.',
      'Copy the key (it starts with sk-ant-) and paste it below.',
    ],
    cost: 'Pay as you go with Anthropic. A Claude.ai subscription does not include API use.',
  },
  {
    id: 'openai',
    name: 'ChatGPT',
    company: 'OpenAI',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPage: 'OpenAI API keys',
    steps: [
      'Sign in to the OpenAI Platform and add billing.',
      'Open API keys and choose Create new secret key.',
      'Copy the key (it starts with sk-) and paste it below.',
    ],
    cost: 'Pay as you go with OpenAI. A ChatGPT subscription does not include API use.',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    company: 'Google',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPage: 'Google AI Studio API keys',
    steps: [
      'Sign in to Google AI Studio.',
      'Choose Create API key. For the free tier, use a project with no billing account.',
      'Copy the key and paste it below.',
    ],
    cost: 'Free tier available. On the free tier, Google may use what you send to improve its products.',
  },
  {
    id: 'xai',
    name: 'Grok',
    company: 'xAI',
    keyUrl: 'https://console.x.ai',
    keyPage: 'xAI Console',
    steps: [
      'Sign in to the xAI Console and add credits.',
      'Open API keys and create a key.',
      'Copy the key (it starts with xai-) and paste it below.',
    ],
    cost: 'Pay as you go with xAI.',
  },
  {
    id: 'meta',
    name: 'Muse',
    company: 'Meta',
    keyUrl: 'https://dev.meta.ai/api-keys',
    keyPage: 'Meta Model API keys',
    steps: [
      'Sign in to the Meta Model API (available to developers in the US) and add a payment card.',
      'Open API keys and create a key.',
      'Copy the key and paste it below.',
    ],
    cost: 'Pay as you go with Meta. There is no free tier.',
  },
];

export const guideFor = (provider: KeyedProvider) =>
  PROVIDER_GUIDES.find((guide) => guide.id === provider)!;

export const dataNotice = (provider: KeyedProvider) => {
  const { company } = guideFor(provider);
  return `Hosted runs send this task’s text, and project notes if you include them, to ${company} under your account and its terms. Do not run them on information you cannot share with ${company}.`;
};
