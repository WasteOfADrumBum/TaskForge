import { Schema, model } from 'mongoose';
import { KEYED_PROVIDERS } from '../../ai/keyedProviders';

// A user's saved AI provider key (KAN-85), encrypted with AES-256-GCM under the server secret
// AI_KEY_ENCRYPTION_KEY. Only the last four characters are kept in the clear, to show which key
// is saved. One key per provider per user.
const aiProviderKeySchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    provider: { type: String, enum: KEYED_PROVIDERS, required: true },
    ciphertext: { type: String, required: true },
    iv: { type: String, required: true },
    tag: { type: String, required: true },
    // Which encryption key version sealed it, so the secret can be rotated later.
    keyVersion: { type: Number, required: true, default: 1 },
    last4: { type: String, required: true, maxlength: 4 },
  },
  { timestamps: true },
);
aiProviderKeySchema.index({ owner: 1, provider: 1 }, { unique: true });

export const AiProviderKey = model('AiProviderKey', aiProviderKeySchema);
