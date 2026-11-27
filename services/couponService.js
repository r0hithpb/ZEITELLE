import mongoose from "mongoose";
import Coupon from "../models/couponModel.js";

/**
 * Validate a coupon and calculate its discount.
 *
 * @param {string} code - Coupon code entered by the user
 * @param {string} userId - Logged-in user's ID
 * @param {number} subtotal - Order subtotal after product discounts
 */
export const validateAndCalculateCoupon = async (
    code,
    userId,
    subtotal
) => {
    if (!code || !code.trim()) {
        throw new Error("Please enter a coupon code.");
    }

    if (!userId) {
        throw new Error("Please log in to apply a coupon.");
    }

    const orderSubtotal = Number(subtotal);

    if (!Number.isFinite(orderSubtotal) || orderSubtotal <= 0) {
        throw new Error("Invalid order amount.");
    }

    const normalizedCode = code.trim().toUpperCase();

    const coupon = await Coupon.findOne({
        code: normalizedCode
    });

    if (!coupon) {
        throw new Error("Invalid coupon code.");
    }

    const now = new Date();

    if (!coupon.isActive) {
        throw new Error("This coupon is currently inactive.");
    }

    if (now < coupon.startsAt) {
        throw new Error("This coupon is not available yet.");
    }

    if (now > coupon.expiresAt) {
        throw new Error("This coupon has expired.");
    }

    if (
        coupon.usageLimit != null &&
        coupon.usedCount >= coupon.usageLimit
    ) {
        throw new Error("This coupon usage limit has been reached.");
    }

    if (orderSubtotal < coupon.minOrderAmount) {
        throw new Error(
            `Minimum order amount of ₹${coupon.minOrderAmount} is required.`
        );
    }

        const userUsage = (coupon.usedBy || []).find(
            entry => entry.user.toString() === userId.toString()
        );

        const userUsageCount = userUsage
            ? userUsage.usageCount
            : 0;

        // Each customer can use a particular coupon only once.
        if (userUsageCount >= 1) {
            throw new Error(
                "You have already used this coupon."
            );
        }

    let couponDiscount = 0;

    if (coupon.discountType === "PERCENTAGE") {
        couponDiscount =
            orderSubtotal * coupon.discountValue / 100;
    } else if (coupon.discountType === "FIXED") {
        couponDiscount = coupon.discountValue;
    }

    if (coupon.maxDiscountAmount != null) {
        couponDiscount = Math.min(
            couponDiscount,
            coupon.maxDiscountAmount
        );
    }

    // A coupon cannot discount more than the order subtotal.
    couponDiscount = Math.min(
        couponDiscount,
        orderSubtotal
    );

    couponDiscount = Math.round(couponDiscount * 100) / 100;

    if (couponDiscount <= 0) {
        throw new Error("This coupon does not provide a valid discount.");
    }

    return {
        coupon,
        couponDiscount
    };
};









/**
 * Record coupon usage after a successful order.
 * Supports multiple uses per customer and MongoDB transactions.
 */
export const recordCouponUsage = async (
    couponId,
    userId,
    session = null
) => {
    if (!couponId || !userId) {
        throw new Error("Coupon and user information are required.");
    }

    const userObjectId = new mongoose.Types.ObjectId(
        userId.toString()
    );


    const now = new Date();

    const filter = {
        _id: couponId,
        isActive: true,

        // Coupon must be within its validity period.
        startsAt: { $lte: now },
        expiresAt: { $gte: now },

        $expr: {
            $let: {
                vars: {
                    userUsage: {
                        $filter: {
                            input: { $ifNull: ["$usedBy", []] },
                            as: "usage",
                            cond: {
                                $eq: ["$$usage.user", userObjectId]
                            }
                        }
                    }
                },
                in: {
                    $and: [
                        {
                            $or: [
                                { $eq: ["$usageLimit", null] },
                                { $lt: ["$usedCount", "$usageLimit"] }
                            ]
                        },
                            {
                                $lt: [
                                    {
                                        $ifNull: [
                                            {
                                                $arrayElemAt: [
                                                    "$$userUsage.usageCount",
                                                    0
                                                ]
                                            },
                                            0
                                        ]
                                    },
                                    1
                                ]
                            }
                    ]
                }
            }
        }
    };


    const update = [
        {
            $set: {
                    usedCount: {
                        $add: [
                            { $ifNull: ["$usedCount", 0] },
                            1
                        ]
                    },
                usedBy: {
                    $let: {
                        vars: {
                            existingUsage: {
                                $filter: {
                                    input: { $ifNull: ["$usedBy", []] },
                                    as: "usage",
                                    cond: {
                                        $eq: ["$$usage.user", userObjectId]
                                    }
                                }
                            }
                        },

                        in: {
                            $cond: [
                                { $gt: [{ $size: "$$existingUsage" }, 0] },

                                {
                                    $map: {
                                        input: { $ifNull: ["$usedBy", []] },
                                        as: "usage",
                                        in: {
                                            $cond: [
                                                {
                                                    $eq: [
                                                        "$$usage.user",
                                                        userObjectId
                                                    ]
                                                },
                                                {
                                                    $mergeObjects: [
                                                        "$$usage",
                                                        {
                                                            usageCount: {
                                                                $add: [
                                                                    { $ifNull: ["$$usage.usageCount", 0] },
                                                                    1
                                                                ]
                                                            }
                                                        }
                                                    ]
                                                },
                                                "$$usage"
                                            ]
                                        }
                                    }
                                },

                                {
                                    $concatArrays: [
                                        { $ifNull: ["$usedBy", []] },
                                        [
                                            {
                                                user: userObjectId,
                                                usageCount: 1
                                            }
                                        ]
                                    ]
                                }
                            ]
                        }
                    }
                }
            }
        }
    ];

    const options = {
        new: true,
        updatePipeline: true,
        ...(session ? { session } : {})
    };

    const coupon = await Coupon.findOneAndUpdate(
        filter,
        update,
        options
    );

    if (!coupon) {
        throw new Error(
            "Coupon usage limit has been reached or the coupon is inactive."
        );
    }

    return coupon;
};





/**
 * Get coupons that a customer can currently use.
 *
 * @param {string} userId - Logged-in customer's ID
 * @param {number} subtotal - Order subtotal after product discounts
 */
export const getAvailableCoupons = async (userId, subtotal) => {
    if (!userId || !Number.isFinite(Number(subtotal))) {
        return [];
    }

    const now = new Date();

    // Fetch active coupons within their validity period
    // and meeting the minimum order amount.
    const coupons = await Coupon.find({
        isActive: true,
        startsAt: { $lte: now },
        expiresAt: { $gte: now },
        minOrderAmount: { $lte: Number(subtotal) }
    }).lean();

    // Apply global and customer-specific usage restrictions.
    const availableCoupons = coupons.filter((coupon) => {

        // Check overall usage limit
        const globalLimitReached =
            coupon.usageLimit != null &&
            coupon.usedCount >= coupon.usageLimit;

        if (globalLimitReached) {
            return false;
        }

        // Find this customer's usage record
        const customerUsage = (coupon.usedBy || []).find(
            (entry) => String(entry.user) === String(userId)
        );

        const customerUsageCount = customerUsage?.usageCount || 0;

        // Default old coupons to one use per customer too.
        return customerUsageCount < 1;
    });

    return availableCoupons.map((coupon) => ({
        _id: coupon._id,
        code: coupon.code,
        description: coupon.description,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        minOrderAmount: coupon.minOrderAmount,
        maxDiscountAmount: coupon.maxDiscountAmount
    }));
};