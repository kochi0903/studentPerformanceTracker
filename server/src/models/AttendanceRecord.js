import mongoose from 'mongoose';

export const ATTENDANCE_STATUSES = ['Present', 'Late', 'Absent'];

const attendanceEntrySchema = new mongoose.Schema(
  {
    associateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Associate',
      required: true,
    },
    associateName: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      enum: ATTENDANCE_STATUSES,
      required: true,
    },
    remarks: {
      type: String,
      default: '',
    },
    markedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    markedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const attendanceRecordSchema = new mongoose.Schema(
  {
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Batch',
      required: true,
    },
    date: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    records: {
      type: [attendanceEntrySchema],
      default: [],
    },
    summary: {
      present: { type: Number, default: 0 },
      late: { type: Number, default: 0 },
      absent: { type: Number, default: 0 },
    },
    markedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

attendanceRecordSchema.index({ batchId: 1, date: 1 }, { unique: true });

const AttendanceRecord =
  mongoose.models.AttendanceRecord ||
  mongoose.model('AttendanceRecord', attendanceRecordSchema);

export default AttendanceRecord;
