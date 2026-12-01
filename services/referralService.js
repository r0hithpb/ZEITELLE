import crypto from "crypto";
import User from "../models/userModel.js";
import Order from "../models/orderModel.js";
import Referral from "../models/referralModel.js";
import { creditWallet } from "./walletService.js";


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


export const REFERRAL_REWARD_TRIGGER =
    String(process.env.REFERRAL_REWARD_TRIGGER || "SIGNUP")
        .trim()
        .toUpperCase() === "DELIVERY"
        ? "DELIVERY"
        : "SIGNUP";

// Printed once when the server starts. If you do NOT see this line in the
// terminal after restarting, the new referral code is not the code running.
console.log(
    `[REFERRAL] Service loaded. Rewards are paid at: ${REFERRAL_REWARD_TRIGGER}. Referrer Rs.${REFERRAL_REWARDS.referrer}, new customer Rs.${REFERRAL_REWARDS.referred}`
);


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



const settleReferral = async (
    referral,
    { orderId = null, referrerDescription, referredDescription }
) => {

    // Credit the referrer (the customer who shared the code / link)
    if (referral.referrerRewardStatus === "PENDING") {
        const referrer = await User.findById(referral.referrer)
            .select("isBlocked")
            .lean();

        const referrerEligible = referrer && referrer.isBlocked !== true;

        if (referrerEligible && referral.referrerRewardAmount > 0) {
            await creditWallet({
                userId: referral.referrer,
                amount: referral.referrerRewardAmount,
                description: referrerDescription,
                reference: `REFERRAL-REFERRER-${referral._id}`
            });

            referral.referrerRewardStatus = "CREDITED";
            referral.referrerRewardedAt = new Date();
        } else {
            referral.referrerRewardStatus = "NOT_APPLICABLE";
        }

        await referral.save();
    }

    // Credit the new customer (the one who used the code / link)
    if (referral.referredRewardStatus === "PENDING") {
        if (referral.referredRewardAmount > 0) {
            await creditWallet({
                userId: referral.referredUser,
                amount: referral.referredRewardAmount,
                description: referredDescription,
                orderId,
                reference: `REFERRAL-REFERRED-${referral._id}`
            });

            referral.referredRewardStatus = "CREDITED";
            referral.referredRewardedAt = new Date();
        } else {
            referral.referredRewardStatus = "NOT_APPLICABLE";
        }

        await referral.save();
    }

    // Both sides settled
    if (
        referral.referrerRewardStatus !== "PENDING" &&
        referral.referredRewardStatus !== "PENDING"
    ) {
        referral.status = "COMPLETED";
        await referral.save();
    }

    return referral;
};




export const processSignupReferralReward = async (
    referredUserId,
    { force = false } = {}
) => {
    if (!force && REFERRAL_REWARD_TRIGGER !== "SIGNUP") {
        return null;
    }

    let referral = await Referral.findOne({
        referredUser: referredUserId,
        status: { $in: ["PENDING", "QUALIFIED"] }
    });

    if (!referral) {
        return null;
    }

    // Qualify. The status filter makes sure only ONE request can move the
    if (referral.status === "PENDING") {
        const qualified = await Referral.findOneAndUpdate(
            { _id: referral._id, status: "PENDING" },
            {
                $set: {
                    status: "QUALIFIED",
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

    return settleReferral(referral, {
        referrerDescription: "Referral reward: your friend joined using your code",
        referredDescription: "Welcome reward: you joined through a referral"
    });
};



export const processReferralReward = async (orderOrId) => {
    const order = orderOrId?._id
        ? orderOrId
        : await Order.findById(orderOrId);

    if (!order || order.orderStatus !== "DELIVERED") {
        return null;
    }

    if (
        REFERRAL_REWARD_TRIGGER === "DELIVERY" &&
        Number(order.totalAmount) < REFERRAL_REWARDS.minOrderAmount
    ) {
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

        if (!qualified) {
            return null;
        }

        referral = qualified;
    }

    return settleReferral(referral, {
        orderId: order._id,
        referrerDescription: "Referral reward: your friend's first order was delivered",
        referredDescription: "Welcome reward: you joined through a referral"
    });
};