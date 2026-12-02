import { Schema, model } from 'mongoose';

export const OAUTH_PROVIDERS = ['google', 'github'] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];
// simulation: canned output; free: the site's Gemini key; local: the user's own Ollama in their
// browser (KAN-86); the rest are bring-your-own-key providers.
export const AI_CHOICES = [
  'simulation',
  'free',
  'local',
  'anthropic',
  'openai',
  'gemini',
  'xai',
  'meta',
] as const;
export type AiChoice = (typeof AI_CHOICES)[number];

// A sign-in method from an outside provider (KAN-84). `subject` is the provider's stable
// account id, so a returning sign-in matches even if the email there changes.
const identitySchema = new Schema(
  {
    provider: { type: String, enum: OAUTH_PROVIDERS, required: true },
    subject: { type: String, required: true, maxlength: 200 },
    email: { type: String, lowercase: true, trim: true, maxlength: 254 },
    linkedAt: { type: Date, required: true },
  },
  { _id: false },
);

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // Absent for accounts created through Google or GitHub until a password is set by reset.
    password: { type: String },
    // True once the address is proven: created by a provider that verified it, or a completed
    // password reset (the link was sent to it). Only verified accounts can be auto-linked.
    emailVerified: { type: Boolean, default: false },
    identities: { type: [identitySchema], default: [] },
    // Bumped when a password reset completes; sign-in tokens with an older version stop working.
    tokenVersion: { type: Number, default: 0, min: 0 },
    // Which AI runs this user's hosted drafts (KAN-85), and which model. No keys live here.
    aiSettings: {
      type: new Schema(
        {
          provider: { type: String, enum: AI_CHOICES, required: true },
          model: { type: String, maxlength: 100 },
        },
        { _id: false },
      ),
      default: undefined,
    },
    // Set only on a "Try the demo" account (KAN-87): when it and everything it owns is deleted.
    demoExpiresAt: { type: Date },
  },
  { timestamps: true },
);
// One TaskForge account per outside account.
userSchema.index(
  { 'identities.provider': 1, 'identities.subject': 1 },
  { unique: true, partialFilterExpression: { 'identities.subject': { $exists: true } } },
);

// The demo sweep looks up expired demo accounts; sparse keeps real accounts out of the index.
userSchema.index({ demoExpiresAt: 1 }, { sparse: true });

export const User = model('User', userSchema);
