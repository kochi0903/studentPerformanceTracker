import mongoose from 'mongoose';
import { MILESTONE_CODES } from './Batch.js';

export const ASSESSMENT_CATEGORIES = [
  'weekly_practice',
  'weekly_assessment',
  'milestone_mock',
  'milestone_exam',
];

export const ASSESSMENT_SOURCES = ['manual', 'excel_upload'];

const assessmentSchema = new mongoose.Schema(
  {
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Batch',
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      enum: ASSESSMENT_CATEGORIES,
      required: true,
    },
    milestoneCode: {
      type: String,
      enum: [...MILESTONE_CODES, null],
      default: null,
    },
    week: {
      type: Number,
      min: 1,
    },
    maxScore: {
      type: Number,
      required: true,
      min: 1,
    },
    date: {
      type: Date,
      default: Date.now,
    },
    source: {
      type: String,
      enum: ASSESSMENT_SOURCES,
      default: 'manual',
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

assessmentSchema.index({ batchId: 1, category: 1, date: -1 });
assessmentSchema.index({ batchId: 1, milestoneCode: 1 });

const Assessment =
  mongoose.models.Assessment || mongoose.model('Assessment', assessmentSchema);

export default Assessment;
