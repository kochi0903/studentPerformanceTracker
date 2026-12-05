import mongoose from 'mongoose';
import { MILESTONE_CODES } from './Batch.js';

export const ASSOCIATE_STATUSES = ['Active', 'Quit', 'Failed'];
export const MAX_STATUS_HISTORY = 50;

const statusHistoryEntrySchema = new mongoose.Schema(
  {
    fromStatus: {
      type: String,
      enum: ASSOCIATE_STATUSES,
      required: true,
    },
    toStatus: {
      type: String,
      enum: ASSOCIATE_STATUSES,
      required: true,
    },
    reason: {
      type: String,
      default: '',
      trim: true,
    },
    milestoneCode: {
      type: String,
      enum: [...MILESTONE_CODES, null],
      default: null,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    changedByName: {
      type: String,
      default: '',
    },
    changedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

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
    statusHistory: {
      type: [statusHistoryEntrySchema],
      default: [],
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

associateSchema.pre('save', function () {
  if (Array.isArray(this.statusHistory) && this.statusHistory.length > MAX_STATUS_HISTORY) {
    this.statusHistory = this.statusHistory.slice(-MAX_STATUS_HISTORY);
  }
});

associateSchema.index({ batchId: 1, status: 1 });

const Associate =
  mongoose.models.Associate || mongoose.model('Associate', associateSchema);

export default Associate;
