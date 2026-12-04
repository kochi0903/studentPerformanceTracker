import mongoose from 'mongoose';

export const LIVE_SESSION_STATUSES = ['active', 'completed'];

const liveSessionSchema = new mongoose.Schema(
  {
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Batch',
      required: true,
    },
    week: {
      type: Number,
      required: true,
      min: 1,
    },
    date: {
      type: Date,
      default: Date.now,
    },
    status: {
      type: String,
      enum: LIVE_SESSION_STATUSES,
      default: 'active',
    },
    presentAssociateIds: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Associate',
        },
      ],
      default: [],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    endedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

liveSessionSchema.index({ batchId: 1, week: -1, createdAt: -1 });

const LiveSession =
  mongoose.models.LiveSession || mongoose.model('LiveSession', liveSessionSchema);

export default LiveSession;
