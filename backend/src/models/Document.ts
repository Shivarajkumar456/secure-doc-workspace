import { Schema, model } from 'mongoose';
import { IDocument, IDocumentVersion } from '../types';

const documentVersionSchema = new Schema<IDocumentVersion>({
  versionNumber: { type: Number, required: true },
  storagePath: { type: String, required: true }, // Path on disk
  size: { type: Number, required: true },
  uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  uploadedAt: { type: Date, default: Date.now },
}, { _id: false });

const documentSchema = new Schema<IDocument>({
  filename: { type: String, required: true },
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  fileType: { type: String, enum: ['pdf', 'csv', 'txt'], required: true },
  size: { type: Number, required: true },
  currentVersion: { type: Number, required: true, default: 1 },
  versions: [documentVersionSchema],
  deletedAt: { type: Date, default: null },
  deletedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  purgeAt: { type: Date, default: null },
  sharedWith: [
    {
      user: { type: Schema.Types.ObjectId, ref: 'User' },
      group: { type: Schema.Types.ObjectId, ref: 'Group' },
      access: { type: String, enum: ['view', 'edit'], required: true },
    },
  ],
}, { timestamps: true });

// Indexes for fast permission-scoped queries and purge jobs
documentSchema.index({ owner: 1, deletedAt: 1 });
documentSchema.index({ 'sharedWith.user': 1, deletedAt: 1 });
documentSchema.index({ 'sharedWith.group': 1, deletedAt: 1 });
documentSchema.index({ purgeAt: 1 });
documentSchema.index({ fileType: 1, deletedAt: 1 });

const Document = model<IDocument>('Document', documentSchema);

export default Document;
