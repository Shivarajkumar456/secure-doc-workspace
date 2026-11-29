import { Types } from 'mongoose';
import { Request } from 'express';

export interface IUser {
  _id?: Types.ObjectId;
  name: string;
  email: string;
  password?: string;
  role: 'admin' | 'editor' | 'viewer';
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IDocumentVersion {
  versionNumber: number;
  storagePath: string;
  size: number;
  uploadedBy: Types.ObjectId;
  uploadedAt: Date;
}

export interface IDocument {
  _id?: Types.ObjectId;
  filename: string;
  owner: Types.ObjectId;
  fileType: 'pdf' | 'csv' | 'txt';
  size: number;
  createdAt?: Date;
  updatedAt?: Date;
  currentVersion: number;
  versions: IDocumentVersion[];
  deletedAt?: Date;
  deletedBy?: Types.ObjectId;
  purgeAt?: Date;
  sharedWith?: {
    user?: Types.ObjectId;
    group?: Types.ObjectId;
    access: 'view' | 'edit';
  }[];
}

export interface IGroup {
  _id?: Types.ObjectId;
  name: string;
  members: Types.ObjectId[];
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IShareLink {
  _id?: Types.ObjectId;
  document: Types.ObjectId;
  token: string;
  expiresAt: Date;
  createdBy: Types.ObjectId;
  label?: string;
  createdAt?: Date;
}

export interface IAuthRequest extends Request {
  userId?: Types.ObjectId;
  userRole?: 'admin' | 'editor' | 'viewer';
  userEmail?: string;
  document?: IDocument;
  shareLink?: IShareLink;
}
