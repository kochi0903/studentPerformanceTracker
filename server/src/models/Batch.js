import mongoose from 'mongoose';

export const MILESTONE_CODES = ['MS-01', 'MS-02', 'MS-03', 'MS-04'];

const DEFAULT_MILESTONES = [
  { code: 'MS-01', label: 'Milestone 1', order: 1, enabled: true },
  { code: 'MS-02', label: 'Milestone 2', order: 2, enabled: true },
  { code: 'MS-03', label: 'Milestone 3', order: 3, enabled: true },
];

const milestoneSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      enum: MILESTONE_CODES,
      required: true,
    },
    label: {
      type: String,
      trim: true,
    },
    order: {
      type: Number,
    },
    enabled: {
      type: Boolean,
      default: true,
    },
  },
  { _id: false }
);

const batchSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
    },
    milestones: {
      type: [milestoneSchema],
      default: () => DEFAULT_MILESTONES.map((m) => ({ ...m })),
    },
    currentMilestone: {
      type: String,
      enum: MILESTONE_CODES,
      default: 'MS-01',
    },
    currentWeek: {
      type: Number,
      default: 1,
      min: 1,
    },
    minTestsForSummary: {
      type: Number,
      default: 2,
      min: 1,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    isArchived: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

batchSchema.index({ isArchived: 1, createdAt: -1 });

const Batch = mongoose.models.Batch || mongoose.model('Batch', batchSchema);

export default Batch;
