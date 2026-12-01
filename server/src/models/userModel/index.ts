import { Schema, model } from 'mongoose';

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    // Bumped when a password reset completes; sign-in tokens with an older version stop working.
    tokenVersion: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

export const User = model('User', userSchema);
