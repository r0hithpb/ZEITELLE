
import mongoose from "mongoose";

// Track how many times each customer has used a coupon
const couponUserUsageSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        usageCount: {
            type: Number,
            default: 0,
            min: 0
        }
    },
    { _id: false }
);

const couponSchema = new mongoose.Schema(
    {
        // Coupon code, for example: WELCOME10
        code: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            uppercase: true,
            maxlength: 30
        },

        description: {
            type: String,
            trim: true,
            default: "",
            maxlength: 300
        },

        // Percentage or fixed rupee discount
        discountType: {
            type: String,
            enum: ["PERCENTAGE", "FIXED"],
            required: true
        },

        // Example: 10 means 10%, or 500 means ₹500
        discountValue: {
            type: Number,
            required: true,
            min: 0.01
        },

        // Minimum cart/order subtotal required
        minOrderAmount: {
            type: Number,
            default: 0,
            min: 0
        },

        // Maximum discount allowed for percentage coupons
        maxDiscountAmount: {
            type: Number,
            default: null,
            min: 0
        },

        // Total number of times this coupon can be used
        usageLimit: {
            type: Number,
            default: null,
            min: 1
        },

        // Maximum uses allowed for one customer
        perUserLimit: {
            type: Number,
            default: 1,
            min: 1
        },

        // Total successful uses
        usedCount: {
            type: Number,
            default: 0,
            min: 0
        },

        // Individual customer usage records
        usedBy: {
            type: [couponUserUsageSchema],
            default: []
        },

        startsAt: {
            type: Date,
            required: true,
            default: Date.now
        },

        expiresAt: {
            type: Date,
            required: true
        },

        isActive: {
            type: Boolean,
            default: true
        }
    },
    {
        timestamps: true
    }
);

// Ensure coupon codes are always stored in uppercase
couponSchema.pre("validate", function () {
    if (this.code) {
        this.code = this.code.trim().toUpperCase();
    }
});

// Validate percentage discounts (maximum 90%)
couponSchema.pre("validate", function () {
    if (
        this.discountType === "PERCENTAGE" &&
        this.discountValue > 90
    ) {
        this.invalidate(
            "discountValue",
            "Percentage discount cannot exceed 90%."
        );
    }
});

const Coupon = mongoose.model("Coupon", couponSchema);

export default Coupon;
