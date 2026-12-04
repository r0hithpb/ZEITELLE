import crypto from "crypto";
import mongoose from "mongoose";

import { getWalletByUser, creditWallet } from "../../services/walletService.js";
import { processSignupReferralReward, REFERRAL_REWARDS } from "../../services/referralService.js";
import razorpay from "../../services/razorpayService.js";

const TRANSACTIONS_PER_PAGE = 10;

// Add-money limits (whole rupees). The page JS uses the same numbers.
export const MIN_TOPUP_AMOUNT = 10;
export const MAX_TOPUP_AMOUNT = 50000;

// Wallet balance can never go above this after a top-up
export const MAX_WALLET_BALANCE = 100000;

const TOPUP_PURPOSE = "WALLET_TOPUP";

// ========================================
// USER: WALLET PAGE
// ========================================

export const getWalletPage = async (req, res) => {
    try {
        // Safety net: if this customer joined through a referral and the
        // reward is still waiting, pay it now (safe to repeat, never double pays)
        try {
            await processSignupReferralReward(req.userId);
        } catch (referralError) {
            console.error("[REFERRAL] Wallet page settle error:", referralError);
        }

        const wallet = await getWalletByUser(req.userId);

        // Total money this customer received through Refer & Earn
        // (both the referrer reward and the welcome reward)
        const referralEarnings = Math.round(
            (wallet?.transactions || [])
                .filter(txn =>
                    txn.type === "CREDIT" &&
                    String(txn.reference || "").startsWith("REFERRAL-")
                )
                .reduce((total, txn) => total + Number(txn.amount || 0), 0)
            * 100
        ) / 100;

        // Newest transaction first
        const allTransactions = [...(wallet?.transactions || [])].reverse();

        const totalPages = Math.max(
            1,
            Math.ceil(allTransactions.length / TRANSACTIONS_PER_PAGE)
        );

        const page = Math.min(
            totalPages,
            Math.max(1, parseInt(req.query.page, 10) || 1)
        );

        const start = (page - 1) * TRANSACTIONS_PER_PAGE;

        return res.render("user/wallet", {
            balance: Number(wallet?.balance) || 0,
            referralEarnings,
            referralRewards: REFERRAL_REWARDS,
            transactions: allTransactions.slice(start, start + TRANSACTIONS_PER_PAGE),
            totalTransactions: allTransactions.length,
            currentPage: page,
            totalPages,
            minTopup: MIN_TOPUP_AMOUNT,
            maxTopup: MAX_TOPUP_AMOUNT,
            maxBalance: MAX_WALLET_BALANCE
        });

    } catch (error) {
        console.error("Wallet page error:", error);

        return res.status(500).send("Unable to load your wallet. Please try again.");
    }
};

// ========================================
// USER: ADD MONEY - VALIDATE AMOUNT
// ========================================

// Returns { error } or { amount } (whole rupees)
const validateTopupAmount = (rawAmount, currentBalance) => {
    if (rawAmount === undefined || rawAmount === null || String(rawAmount).trim() === "") {
        return { error: "Please enter the amount you want to add." };
    }

    // Only plain digits: blocks "1e5", "-100", "12.5", "abc", " 0x10" etc.
    if (!/^\d+$/.test(String(rawAmount).trim())) {
        return { error: "Please enter a valid amount in whole rupees (numbers only)." };
    }

    const amount = Number(String(rawAmount).trim());

    if (!Number.isSafeInteger(amount)) {
        return { error: "Please enter a valid amount." };
    }

    if (amount < MIN_TOPUP_AMOUNT) {
        return { error: `The minimum amount you can add is ₹${MIN_TOPUP_AMOUNT}.` };
    }

    if (amount > MAX_TOPUP_AMOUNT) {
        return {
            error: `You can add a maximum of ₹${MAX_TOPUP_AMOUNT.toLocaleString("en-IN")} at a time.`
        };
    }

    if (currentBalance + amount > MAX_WALLET_BALANCE) {
        const room = Math.max(0, MAX_WALLET_BALANCE - currentBalance);

        return {
            error: `Your wallet can hold up to ₹${MAX_WALLET_BALANCE.toLocaleString("en-IN")}. You can add up to ₹${room.toLocaleString("en-IN")} more.`
        };
    }

    return { amount };
};

// ========================================
// USER: ADD MONEY - CREATE RAZORPAY ORDER
// ========================================

export const createWalletTopupOrder = async (req, res) => {
    try {
        const wallet = await getWalletByUser(req.userId);
        const currentBalance = Number(wallet?.balance) || 0;

        const result = validateTopupAmount(req.body?.amount, currentBalance);

        if (result.error) {
            return res.status(400).json({ success: false, message: result.error });
        }

        const razorpayOrder = await razorpay.orders.create({
            amount: result.amount * 100, // paise
            currency: "INR",
            receipt: `WTOP-${String(req.userId).slice(-8)}-${Date.now()}`.slice(0, 40),
            notes: {
                purpose: TOPUP_PURPOSE,
                userId: String(req.userId)
            }
        });

        return res.status(200).json({
            success: true,
            key: process.env.RAZORPAY_KEY_ID,
            razorpayOrderId: razorpayOrder.id,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            customer: {
                name: `${req.user.firstName} ${req.user.lastName}`.trim(),
                email: req.user.email
            }
        });

    } catch (error) {
        console.error("Create wallet top-up order error:", error?.error || error);

        return res.status(500).json({
            success: false,
            message: "Unable to start the payment. Please try again."
        });
    }
};

// ========================================
// USER: ADD MONEY - VERIFY PAYMENT AND CREDIT WALLET
// ========================================

export const verifyWalletTopupPayment = async (req, res) => {
    try {
        const {
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature
        } = req.body || {};

        if (
            typeof razorpay_order_id !== "string" ||
            typeof razorpay_payment_id !== "string" ||
            typeof razorpay_signature !== "string" ||
            !razorpay_order_id ||
            !razorpay_payment_id ||
            !razorpay_signature
        ) {
            return res.status(400).json({ success: false, message: "Invalid payment details." });
        }

        // 1. Verify the signature
        const generatedSignature = crypto
            .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest("hex");

        const receivedBuffer = Buffer.from(razorpay_signature, "hex");
        const generatedBuffer = Buffer.from(generatedSignature, "hex");

        if (
            receivedBuffer.length !== generatedBuffer.length ||
            !crypto.timingSafeEqual(receivedBuffer, generatedBuffer)
        ) {
            return res.status(400).json({
                success: false,
                message: "Payment signature verification failed."
            });
        }

        // 2. Confirm the order was created for THIS user as a wallet top-up
        const rpOrder = await razorpay.orders.fetch(razorpay_order_id);

        if (
            rpOrder?.notes?.purpose !== TOPUP_PURPOSE ||
            String(rpOrder?.notes?.userId) !== String(req.userId)
        ) {
            return res.status(400).json({
                success: false,
                message: "This payment does not belong to a wallet top-up."
            });
        }

        // 3. Confirm with Razorpay that the money was really captured
        const payment = await razorpay.payments.fetch(razorpay_payment_id);

        if (
            payment.order_id !== razorpay_order_id ||
            payment.status !== "captured" ||
            payment.currency !== "INR" ||
            Number(payment.amount) !== Number(rpOrder.amount)
        ) {
            return res.status(400).json({
                success: false,
                message: "Payment has not been successfully captured."
            });
        }

        const amountInRupees = Number(payment.amount) / 100;

        // 4. Credit the wallet. The reference is unique per payment, so
        // refreshing or retrying can never add the money twice.
        await creditWallet({
            userId: new mongoose.Types.ObjectId(String(req.userId)),
            amount: amountInRupees,
            description: "Money added to wallet",
            reference: `WALLET_TOPUP:${razorpay_payment_id}`
        });

        return res.status(200).json({
            success: true,
            message: `₹${amountInRupees.toLocaleString("en-IN")} has been added to your wallet.`
        });

    } catch (error) {
        console.error("Verify wallet top-up error:", error?.error || error);

        return res.status(500).json({
            success: false,
            message: "We could not confirm your payment. If money was deducted, it will be reflected in your wallet shortly or refunded by Razorpay."
        });
    }
};