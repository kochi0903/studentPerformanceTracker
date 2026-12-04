import mongoose from 'mongoose';
import { MILESTONE_CODES } from './Batch.js';

export const ASSOCIATE_STATUSES = ['Active', 'Quit', 'Failed'];

const associateSchema = new mongoose.Schema(
  {
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Batch',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      lowercase: true,
      trim: true,
    },
    associateCode: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      enum: ASSOCIATE_STATUSES,
      default: 'Active',
    },
    statusUpdatedAt: {
      type: Date,
    },
    statusReason: {
      type: String,
      default: '',
    },
    statusMilestone: {
      type: String,
      enum: [...MILESTONE_CODES, null],
      default: null,
    },
    tags: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

associateSchema.index({ batchId: 1, status: 1 });

const Associate =
  mongoose.models.Associate || mongoose.model('Associate', associateSchema);

export default Associate;
