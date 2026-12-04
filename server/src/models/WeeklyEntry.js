import mongoose from 'mongoose';

export const WEEKLY_RATINGS = [
  'Need Support',
  'Average',
  'Good',
  'Outstanding',
];

const weeklyEntrySchema = new mongoose.Schema(
  {
    associateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Associate',
      required: true,
      index: true,
    },
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Batch',
      required: true,
    },
    sessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LiveSession',
    },
    week: {
      type: Number,
      required: true,
      min: 1,
    },
    rating: {
      type: String,
      enum: WEEKLY_RATINGS,
      required: true,
    },
    attended: {
      type: Boolean,
      default: true,
    },
    completed: {
      type: Boolean,
      default: false,
    },
    notes: {
      type: String,
      default: '',
    },
    starFlag: {
      type: Boolean,
      default: false,
    },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

weeklyEntrySchema.index({ batchId: 1, week: 1 });
weeklyEntrySchema.index(
  { sessionId: 1, associateId: 1 },
  {
    unique: true,
    partialFilterExpression: { sessionId: { $type: 'objectId' } },
  }
);

const WeeklyEntry =
  mongoose.models.WeeklyEntry || mongoose.model('WeeklyEntry', weeklyEntrySchema);

export default WeeklyEntry;
