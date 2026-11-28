
import mongoose from "mongoose";

const referralSchema = new mongoose.Schema(
    {
        referrer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        referredUser: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true
        },

        referralCode: {
            type: String,
            required: true,
            uppercase: true,
            trim: true
        },

        referralMethod: {
            type: String,
            enum: ["LINK", "CODE"],
            required: true
        },

        status: {
            type: String,
            enum: ["PENDING", "QUALIFIED", "COMPLETED", "REJECTED"],
            default: "PENDING"
        },

        qualifyingOrder: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            default: null
        },

        qualifiedAt: {
            type: Date,
            default: null
        },

        referrerRewardAmount: {
            type: Number,
            default: 0,
            min: 0
        },

        referredRewardAmount: {
            type: Number,
            default: 0,
            min: 0
        },

        referrerRewardStatus: {
            type: String,
            enum: ["PENDING", "CREDITED", "NOT_APPLICABLE"],
            default: "PENDING"
        },

        referredRewardStatus: {
            type: String,
            enum: ["PENDING", "CREDITED", "NOT_APPLICABLE"],
            default: "PENDING"
        },

        referrerRewardedAt: {
            type: Date,
            default: null
        },

        referredRewardedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

const Referral = mongoose.model("Referral", referralSchema);

export default Referral;
