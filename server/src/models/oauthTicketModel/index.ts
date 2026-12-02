import { Schema, model } from 'mongoose';

// One-time, short-lived tickets for Google/GitHub sign-in (KAN-84). Only a SHA-256 hash of the
// ticket is stored. `session` tickets hand a finished sign-in to the app; `link` tickets carry a
// signed-in user into a connect-account flow that starts with a browser navigation.
const oauthTicketSchema = new Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: ['session', 'link'], required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: true },
);

export const OAuthTicket = model('OAuthTicket', oauthTicketSchema);
