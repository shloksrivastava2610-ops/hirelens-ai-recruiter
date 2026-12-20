import mongoose from 'mongoose';

const citationSchema = new mongoose.Schema(
  {
    candidateId: { type: mongoose.Schema.Types.ObjectId, ref: 'AnalysisCandidate', default: null },
    candidateName: { type: String, default: '' },
    evidenceId: { type: mongoose.Schema.Types.ObjectId, ref: 'AnalysisEvidence', default: null },
    sourceUrl: { type: String, default: '' },
    label: { type: String, default: '' },
  },
  { _id: false }
);

const chatMessageSchema = new mongoose.Schema(
  {
    analysisId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Analysis',
      required: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true,
    },
    content: {
      type: String,
      required: true,
      maxlength: 8000,
    },
    citations: {
      type: [citationSchema],
      default: [],
    },
    structuredResponse: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    grounded: { type: Boolean, default: true },
    insufficientEvidence: { type: Boolean, default: false },
    modelName: { type: String, default: '' },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

chatMessageSchema.index({ analysisId: 1, createdAt: 1 });
chatMessageSchema.index({ ownerId: 1, analysisId: 1 });

export const ChatMessage = mongoose.model('ChatMessage', chatMessageSchema);
