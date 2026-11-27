import mongoose from "mongoose";

const walletTransactionSchema = new mongoose.Schema(
    {
        type: {
            type: String,
            enum: ["CREDIT", "DEBIT"],
            required: true
        },

        amount: {
            type: Number,
            required: true,
            min: 0
        },

        description: {
            type: String,
            trim: true,
            default: ""
        },

        // Which order this transaction belongs to (if any)
        order: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            default: null
        },

        // Unique key for the event (e.g. "CANCEL:<orderId>:item:2").
        // Used so the same refund can never be credited twice.
        reference: {
            type: String,
            default: ""
        },

        balanceAfter: {
            type: Number,
            default: 0
        },

        createdAt: {
            type: Date,
            default: Date.now
        }
    },
    { _id: true }
);

const walletSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true
        },

        balance: {
            type: Number,
            default: 0,
            min: 0
        },

        transactions: [walletTransactionSchema]
    },
    { timestamps: true }
);

const Wallet = mongoose.model("Wallet", walletSchema);

Wallet.createCollection().catch(() => {});

export default Wallet;