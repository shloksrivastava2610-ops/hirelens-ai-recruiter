import mongoose from 'mongoose';

const resumeSchema = new mongoose.Schema(
  {
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Job',
      required: true,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    storageKey: {
      type: String,
      required: true,
      trim: true,
    },
    mimeType: {
      type: String,
      required: true,
      enum: [
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ],
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    sha256: {
      type: String,
      required: true,
      trim: true,
    },
    parseStatus: {
      type: String,
      enum: ['pending', 'parsed', 'failed'],
      default: 'pending',
      required: true,
    },
    extractedText: {
      type: String,
      default: '',
      select: false,
    },
    parseMetadata: {
      pageCount: { type: Number, default: 0 },
      charCount: { type: Number, default: 0 },
      wordCount: { type: Number, default: 0 },
      isLikelyScanned: { type: Boolean, default: false },
      hyperlinks: { type: [String], default: [] },
      pages: {
        type: [
          {
            pageNumber: Number,
            text: String,
          },
        ],
        default: [],
        select: false,
      },
      parserVersion: { type: String, default: '' },
      errorMessage: { type: String, default: '' },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.storageKey;
        delete ret.extractedText;
        if (ret.parseMetadata) {
          delete ret.parseMetadata.pages;
        }
        delete ret.__v;
        return ret;
      },
    },
  }
);

resumeSchema.index({ jobId: 1, sha256: 1 });
resumeSchema.index({ parseStatus: 1 });

export const Resume = mongoose.model('Resume', resumeSchema);
