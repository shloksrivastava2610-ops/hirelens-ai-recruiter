import mongoose from 'mongoose';

const screeningRunSchema = new mongoose.Schema(
  {
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Job',
      required: true,
    },
    triggeredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      default: undefined,
    },
    status: {
      type: String,
      enum: ['queued', 'processing', 'completed', 'partial_failure', 'failed', 'cancelled'],
      default: 'queued',
      required: true,
    },
    stage: {
      type: String,
      enum: ['queued', 'parsing', 'extracting', 'investigating', 'verifying', 'scoring', 'reporting', 'done'],
      default: 'queued',
      required: true,
    },
    applicationIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Application' }],
      default: [],
    },
    counts: {
      total: { type: Number, default: 0 },
      processed: { type: Number, default: 0 },
      succeeded: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      retried: { type: Number, default: 0 },
    },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    errors: {
      type: [
        {
          applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Application', default: null },
          stage: String,
          code: String,
          message: String,
        },
      ],
      default: [],
    },
  },
  {
    timestamps: true,
    suppressReservedKeysWarning: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

screeningRunSchema.index({ jobId: 1, createdAt: -1 });
screeningRunSchema.index({ status: 1 });
screeningRunSchema.index({ jobId: 1, idempotencyKey: 1 }, { unique: true, sparse: true });

export const ScreeningRun = mongoose.model('ScreeningRun', screeningRunSchema);
