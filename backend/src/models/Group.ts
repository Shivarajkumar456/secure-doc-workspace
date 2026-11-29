import { Schema, model } from 'mongoose';
import { IGroup } from '../types';

const groupSchema = new Schema<IGroup>({
  name: { type: String, required: true, unique: true },
  members: [{ type: Schema.Types.ObjectId, ref: 'User' }],
}, { timestamps: true });

const Group = model<IGroup>('Group', groupSchema);

export default Group;
