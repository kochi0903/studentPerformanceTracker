import mongoose from 'mongoose';

export const USER_ROLES = ['admin', 'manager', 'batch_coordinator', 'trainer', 'ta'];

const userSchema = new mongoose.Schema(
  {
    firebaseUid: {
      type: String,
      unique: true,
      sparse: true,
    },
    name: {
      type: String,
      trim: true,
      default: '',
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    role: {
      type: String,
      enum: USER_ROLES,
      default: 'trainer',
    },
    assignedBatchIds: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Batch',
        },
      ],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ assignedBatchIds: 1 });

const User = mongoose.models.User || mongoose.model('User', userSchema);

export default User;
