import "dotenv/config";
import mongoose from "mongoose";
import User from "../models/userModel.js";
import Referral from "../models/referralModel.js";
import Wallet from "../models/walletModel.js";

// DIAGNOSTIC. Run:  node scripts/checkReferral.js newuser@example.com
const email = String(process.argv[2] || "").trim().toLowerCase();

const line = (label, value) => console.log(`  ${label.padEnd(26)} ${value}`);

const walletInfo = async (userId) => {
    const wallet = await Wallet.findOne({ user: userId }).lean();

    if (!wallet) return "no wallet yet (balance 0)";

    const refs = (wallet.transactions || [])
        .filter(t => String(t.reference || "").startsWith("REFERRAL-"))
        .map(t => `₹${t.amount}`);

    return `balance ₹${wallet.balance}, referral credits: ${refs.length ? refs.join(", ") : "none"}`;
};

const run = async () => {
    if (!email) {
        console.log("Usage: node scripts/checkReferral.js newuser@example.com");
        process.exit(1);
    }

    await mongoose.connect(process.env.MONGO_URI);

    const user = await User.findOne({ email }).lean();

    console.log("\nNEW USER");

    if (!user) {
        line("Found", "NO. This email is not registered at all.");
        await mongoose.disconnect();
        return;
    }

    line("Found", "yes");
    line("Verified (OTP done)", user.isVerified);
    line("Signed up with Google", user.googleId ? "YES" : "no");
    line("Saved pending method", user.pendingReferralMethod || "none");
    line("Saved pending code", user.pendingReferralCode || "none");
    line("Wallet", await walletInfo(user._id));

    const referral = await Referral.findOne({ referredUser: user._id }).lean();

    console.log("\nREFERRAL RECORD");

    if (!referral) {
        line("Found", "NO");
    } else {
        line("Found", "yes");
        line("Method", referral.referralMethod);
        line("Status", referral.status);
        line("Referrer reward", `${referral.referrerRewardStatus} (₹${referral.referrerRewardAmount})`);
        line("New user reward", `${referral.referredRewardStatus} (₹${referral.referredRewardAmount})`);

        const referrer = await User.findById(referral.referrer).lean();

        console.log("\nREFERRER");
        line("Email", referrer?.email || "not found");
        line("Blocked", referrer?.isBlocked ? "YES" : "no");
        line("Wallet", await walletInfo(referral.referrer));
    }

    console.log("\nWHAT THIS MEANS");

    if (!referral && user.googleId) {
        console.log("  Google signup has no code box. A code only works on the email signup form.");
        console.log("  Use the referrer's LINK (/refer/...) before choosing Google sign-in.");
    } else if (!referral && user.pendingReferralMethod && !user.isVerified) {
        console.log("  Code was saved, but the OTP step was not finished yet.");
    } else if (!referral && user.pendingReferralMethod) {
        console.log("  Code was saved but no referral record was created at OTP verification.");
        console.log("  Check the server terminal for \"Referral attribution error\".");
    } else if (!referral) {
        console.log("  No code was saved at signup. The code box was empty when the form was sent,");
        console.log("  or this account was created before the fix / without using the code.");
    } else if (referral.status === "PENDING") {
        console.log("  Referral exists but was not paid. Run: node scripts/settlePendingReferrals.js");
        console.log("  and check REFERRAL_REWARD_TRIGGER in .env is not set to DELIVERY.");
    } else if (referral.referrerRewardStatus === "NOT_APPLICABLE" || referral.referredRewardStatus === "NOT_APPLICABLE") {
        console.log("  A reward amount was 0 or the referrer is blocked. Check REFERRER_REWARD_AMOUNT /");
        console.log("  REFERRED_REWARD_AMOUNT in .env.");
    } else {
        console.log("  Referral is paid. Open the Wallet page and refresh. Credits are in the transaction list.");
    }

    console.log("");
    await mongoose.disconnect();
};

run().catch(error => {
    console.error("Check failed:", error);
    process.exit(1);
});