import mongoose from "mongoose";
import Wallet from "../models/walletModel.js";

const round2 = (value) => Math.round(Number(value) * 100) / 100;

// succeed or fail together. The same `reference` is never credited twice.
export const creditWallet = async ({
    userId,
    amount,
    description,
    orderId = null,
    reference,
    session = null
}) => {
    const creditAmount = round2(amount);

    if (!userId) {
        throw new Error("Wallet credit needs a user.");
    }

    if (!(creditAmount > 0)) {
        throw new Error("Invalid wallet credit amount.");
    }

    if (!reference) {
        throw new Error("Wallet credit needs a reference.");
    }

    const options = session ? { session } : {};

    // Already credited for this event: do nothing
    const existing = await Wallet.findOne(
        { user: userId, "transactions.reference": reference },
        null,
        options
    );

    if (existing) {
        return existing;
    }

    const entry = {
        _id: new mongoose.Types.ObjectId(),
        type: "CREDIT",
        amount: creditAmount,
        description: description || "",
        order: orderId ? new mongoose.Types.ObjectId(String(orderId)) : null,
        reference,
        createdAt: new Date()
    };

    try {
        // One atomic update: add the money and record the transaction.
        await Wallet.updateOne(
            {
                user: userId,
                "transactions.reference": { $ne: reference }
            },
            [
                {
                    $set: {
                        user: userId,
                        balance: {
                            $round: [
                                { $add: [{ $ifNull: ["$balance", 0] }, creditAmount] },
                                2
                            ]
                        }
                    }
                },
                {
                    $set: {
                        transactions: {
                            $concatArrays: [
                                { $ifNull: ["$transactions", []] },
                                [
                                    {
                                        $mergeObjects: [
                                            { $literal: entry },
                                            { balanceAfter: "$balance" }
                                        ]
                                    }
                                ]
                            ]
                        }
                    }
                }
            ],
            { upsert: true, updatePipeline: true, ...options }
        );
    } catch (error) {
        // Duplicate key = this reference was already credited
        if (error?.code !== 11000) {
            throw error;
        }
    }

    return Wallet.findOne({ user: userId }, null, options);
};

export const getWalletByUser = async (userId) => {
    return Wallet.findOne({ user: userId }).lean();
};







export const debitWallet = async ({
    userId,
    amount,
    description,
    orderId = null,
    reference,
    session = null
}) => {
    const debitAmount = round2(amount);

    if (!userId) {
        throw new Error("Wallet debit needs a user.");
    }

    if (!(debitAmount > 0)) {
        throw new Error("Invalid wallet debit amount.");
    }

    if (!reference) {
        throw new Error("Wallet debit needs a reference.");
    }

    const options = session ? { session } : {};

    // Check whether this payment was already deducted.
    const existingWallet = await Wallet.findOne(
        {
            user: userId,
            "transactions.reference": reference
        },
        null,
        options
    );

    if (existingWallet) {
        const existingTransaction = existingWallet.transactions.find(
            transaction => transaction.reference === reference
        );

        if (existingTransaction?.type === "DEBIT") {
            return existingWallet;
        }

        throw new Error("This wallet transaction reference is already in use.");
    }

    const entry = {
        _id: new mongoose.Types.ObjectId(),
        type: "DEBIT",
        amount: debitAmount,
        description: description || "Wallet payment",
        order: orderId ? new mongoose.Types.ObjectId(String(orderId)) : null,
        reference,
        createdAt: new Date()
    };

    // Atomically check the balance, deduct money and record the transaction.
    const result = await Wallet.updateOne(
        {
            user: userId,
            balance: { $gte: debitAmount },
            "transactions.reference": { $ne: reference }
        },
        [
            {
                $set: {
                    balance: {
                        $round: [
                            { $subtract: ["$balance", debitAmount] },
                            2
                        ]
                    }
                }
            },
            {
                $set: {
                    transactions: {
                        $concatArrays: [
                            { $ifNull: ["$transactions", []] },
                            [
                                {
                                    $mergeObjects: [
                                        { $literal: entry },
                                        { balanceAfter: "$balance" }
                                    ]
                                }
                            ]
                        ]
                    }
                }
            }
        ],
        { updatePipeline: true, ...options }
    );

    if (result.modifiedCount === 0) {
        // Another concurrent request may have completed this payment.
        const latestWallet = await Wallet.findOne(
            { user: userId },
            null,
            options
        );

        const duplicateTransaction = latestWallet?.transactions.find(
            transaction => transaction.reference === reference
        );

        if (duplicateTransaction?.type === "DEBIT") {
            return latestWallet;
        }

        throw new Error("Insufficient wallet balance.");
    }

    return Wallet.findOne({ user: userId }, null, options);
};
