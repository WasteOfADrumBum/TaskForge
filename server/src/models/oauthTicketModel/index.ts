import { Schema, model } from 'mongoose';

// One-time, short-lived tickets for Google/GitHub sign-in (KAN-84). Only a SHA-256 hash of the
// ticket is stored.
// - `link`: carries a signed-in user into a connect-account flow that starts with a navigation.
// - `session`: hands a finished sign-in to the app.
// - `pending-link`: hands a finished connect flow back to the signed-in app to confirm.
// `session` and `pending-link` are bound to the browser that started the flow: `binding` is the
// SHA-256 of a nonce only that tab holds, so a ticket cannot be replayed in someone else's browser.
const oauthTicketSchema = new Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: ['session', 'link', 'pending-link'], required: true },
    binding: { type: String, maxlength: 64 },
    identity: {
      type: new Schema(
        {
          provider: { type: String, required: true },
          subject: { type: String, required: true, maxlength: 200 },
          email: { type: String, maxlength: 254 },
        },
        { _id: false },
      ),
      default: undefined,
    },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: true },
);

export const OAuthTicket = model('OAuthTicket', oauthTicketSchema);
