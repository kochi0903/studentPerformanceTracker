import mongoose from 'mongoose';

const settingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      unique: true,
      default: 'workspace',
      trim: true,
    },
    ratingRules: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    minTestsForSummary: {
      type: Number,
      default: 2,
      min: 1,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

const Settings =
  mongoose.models.Settings || mongoose.model('Settings', settingsSchema);

export default Settings;
