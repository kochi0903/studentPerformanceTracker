import mongoose from 'mongoose';

const scoreEntrySchema = new mongoose.Schema(
  {
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Batch',
      required: true,
    },
    assessmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Assessment',
      required: true,
    },
    associateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Associate',
      required: true,
    },
    score: {
      type: Number,
      required: true,
      min: 0,
    },
    maxScore: {
      type: Number,
      required: true,
      min: 1,
    },
    percentage: {
      type: Number,
      min: 0,
      max: 100,
    },
    remarks: {
      type: String,
      default: '',
    },
    branchName: {
      type: String,
      trim: true,
      default: '',
    },
    reportBatchName: {
      type: String,
      trim: true,
      default: '',
    },
    testDuration: {
      type: String,
      trim: true,
      default: '',
    },
    testStatus: {
      type: String,
      trim: true,
      default: '',
    },
    enteredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

scoreEntrySchema.index({ assessmentId: 1, associateId: 1 }, { unique: true });
scoreEntrySchema.index({ batchId: 1, associateId: 1 });

const ScoreEntry =
  mongoose.models.ScoreEntry || mongoose.model('ScoreEntry', scoreEntrySchema);

export default ScoreEntry;
