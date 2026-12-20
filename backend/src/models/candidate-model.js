import mongoose from 'mongoose';

const candidateSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: undefined,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
      maxlength: 40,
    },
    profiles: {
      githubUrl: { type: String, trim: true, default: '' },
      portfolioUrl: { type: String, trim: true, default: '' },
      linkedinUrl: { type: String, trim: true, default: '' },
      otherUrls: { type: [String], default: [] },
    },
    privacyStatus: {
      type: String,
      enum: ['active', 'deletion_requested', 'anonymized'],
      default: 'active',
      required: true,
    },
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

candidateSchema.index({ email: 1 }, { unique: true, sparse: true });
candidateSchema.index({ 'profiles.githubUrl': 1 }, { sparse: true });

export const Candidate = mongoose.model('Candidate', candidateSchema);
