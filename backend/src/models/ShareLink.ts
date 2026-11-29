import { Schema, model } from 'mongoose';
import { IShareLink } from '../types';

const shareLinkSchema = new Schema<IShareLink>({
  document: { type: Schema.Types.ObjectId, ref: 'Document', required: true },
  token: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  label: { type: String, default: '' },
}, { timestamps: true });

shareLinkSchema.index({ document: 1 });
shareLinkSchema.index({ expiresAt: 1 });

const ShareLink = model<IShareLink>('ShareLink', shareLinkSchema);

export default ShareLink;
