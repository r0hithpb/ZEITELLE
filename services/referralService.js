import crypto from "crypto";
import User from "../models/userModel.js";
import Order from "../models/orderModel.js";
import Referral from "../models/referralModel.js";
import { creditWallet } from "./walletService.js";

// ========================================
// REFERRAL REWARD SETTINGS
// Change these here, or override them in .env:
//   REFERRER_REWARD_AMOUNT=100
//   REFERRED_REWARD_AMOUNT=50
//   REFERRAL_MIN_ORDER_AMOUNT=0
// ========================================
const readAmount = (value, fallback) => {
    const amount = Number(value);
    return Number.isFinite(amount) && amount >= 0 ? amount : fallback;
};

export const REFERRAL_REWARDS = {
    // Credited to the customer who shared the code / link
    referrer: readAmount(process.env.REFERRER_REWARD_AMOUNT, 100),

    // Credited to the new customer who signed up with it
    referred: readAmount(process.env.REFERRED_REWARD_AMOUNT, 50),

    // The new customer's first DELIVERED order must be at least this much
    minOrderAmount: readAmount(process.env.REFERRAL_MIN_ORDER_AMOUNT, 0)
};


// Generate a unique referral code.
const generateUniqueReferralCode = async () => {
    let referralCode;
    let existingUser;

    do {
        const randomPart = crypto
            .randomBytes(4)
            .toString("hex")
            .substring(0, 6)
            .toUpperCase();

        referralCode = `ZTL${randomPart}`;

        existingUser = await User.findOne({ referralCode });
    } while (existingUser);

    return referralCode;
};


// Generate a unique referral token.
const generateUniqueReferralToken = async () => {
    let referralToken;
    let existingUser;

    do {
        referralToken = crypto.randomBytes(32).toString("hex");

        existingUser = await User.findOne({ referralToken });
    } while (existingUser);

    return referralToken;
};


// Ensure every customer has referral credentials.
export const ensureReferralCredentials = async (user) => {
    if (!user) {
        throw new Error("User is required to generate referral credentials.");
    }

    let changed = false;

    if (!user.referralCode) {
        user.referralCode = await generateUniqueReferralCode();
        changed = true;
    }

    if (!user.referralToken) {
        user.referralToken = await generateUniqueReferralToken();
        changed = true;
    }

    if (changed) {
        await user.save();
    }

    return {
        referralCode: user.referralCode,
        referralToken: user.referralToken
    };
};


// ========================================
// REFERRAL REWARD
// ========================================

/**
 * Call this after an order has been marked DELIVERED.
 *
 * - Only the referred customer's FIRST qualifying delivered order counts.
 * - Rewards go to the customer's ZEITELLE wallet.
 * - Safe to call more than once for the same order: wallet credits use a
 *   fixed reference per referral, so nobody is ever paid twice, and a
 *   half-finished reward (for example a crash after the first credit) is
 *   completed on the next call.
 *
 * Returns the updated referral, or null when nothing was rewarded.
 */
export const processReferralReward = async (orderOrId) => {
    const order = orderOrId?._id
        ? orderOrId
        : await Order.findById(orderOrId);

    if (!order || order.orderStatus !== "DELIVERED") {
        return null;
    }

    if (Number(order.totalAmount) < REFERRAL_REWARDS.minOrderAmount) {
        return null;
    }

    // The referral still waiting for a reward (or half rewarded)
    let referral = await Referral.findOne({
        referredUser: order.user,
        status: { $in: ["PENDING", "QUALIFIED"] }
    });

    if (!referral) {
        return null;
    }

    // Step 1: qualify. The status filter makes sure only ONE request
    // can move the referral from PENDING to QUALIFIED.
    if (referral.status === "PENDING") {
        const qualified = await Referral.findOneAndUpdate(
            { _id: referral._id, status: "PENDING" },
            {
                $set: {
                    status: "QUALIFIED",
                    qualifyingOrder: order._id,
                    qualifiedAt: new Date(),
                    referrerRewardAmount: REFERRAL_REWARDS.referrer,
                    referredRewardAmount: REFERRAL_REWARDS.referred
                }
            },
            { new: true }
        );

        // Another request qualified it first
        if (!qualified) {
            return null;
        }

        referral = qualified;
    }

    // Step 2: credit the referrer
    if (referral.referrerRewardStatus === "PENDING") {
        const referrer = await User.findById(referral.referrer)
            .select("isBlocked")
            .lean();

        const referrerEligible = referrer && referrer.isBlocked !== true;

        if (referrerEligible && referral.referrerRewardAmount > 0) {
            await creditWallet({
                userId: referral.referrer,
                amount: referral.referrerRewardAmount,
                description: "Referral reward: your friend's first order was delivered",
                reference: `REFERRAL-REFERRER-${referral._id}`
            });

            referral.referrerRewardStatus = "CREDITED";
            referral.referrerRewardedAt = new Date();
        } else {
            referral.referrerRewardStatus = "NOT_APPLICABLE";
        }

        await referral.save();
    }

    // Step 3: credit the new customer
    if (referral.referredRewardStatus === "PENDING") {
        if (referral.referredRewardAmount > 0) {
            await creditWallet({
                userId: referral.referredUser,
                amount: referral.referredRewardAmount,
                description: "Welcome reward: you joined through a referral",
                orderId: order._id,
                reference: `REFERRAL-REFERRED-${referral._id}`
            });

            referral.referredRewardStatus = "CREDITED";
            referral.referredRewardedAt = new Date();
        } else {
            referral.referredRewardStatus = "NOT_APPLICABLE";
        }

        await referral.save();
    }

    // Step 4: both sides settled
    if (
        referral.referrerRewardStatus !== "PENDING" &&
        referral.referredRewardStatus !== "PENDING"
    ) {
        referral.status = "COMPLETED";
        await referral.save();
    }

    return referral;
};