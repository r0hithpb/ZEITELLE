import User from "../../models/userModel.js";
import { setMessage } from "../../utils/message.js";
import Referral from "../../models/referralModel.js";
import { getWalletByUser } from "../../services/walletService.js";
import {
    ensureReferralCredentials,
    REFERRAL_REWARDS,
    REFERRAL_REWARD_TRIGGER,
    processSignupReferralReward
} from "../../services/referralService.js";


// Capture referral token from shared referral URL
export const captureReferralLink = async (req, res) => {
    try {
        const { token } = req.params;

        if (!token) {
            setMessage(res, "error", "Invalid referral link.");
            return res.redirect("/signup");
        }

        const referrer = await User.findOne({
            referralToken: token,
            isVerified: true,
            isBlocked: false
        });

        if (!referrer) {
            setMessage(res, "error", "This referral link is invalid or expired.");
            return res.redirect("/signup");
        }

        // Store referral token temporarily in a secure cookie
        res.cookie("referralToken", token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            maxAge: 30 * 24 * 60 * 60 * 1000,
            path: "/"
        });

        return res.redirect("/signup");

    } catch (error) {
        console.error("Referral link error:", error);

        setMessage(res, "error", "Unable to process referral link.");
        return res.redirect("/signup");
    }
};



// Refer & Earn dashboard
export const getReferralDashboard = async (req, res) => {
    try {

        const user = await User.findById(req.userId);

        if (!user) {
            setMessage(res, "error", "User account not found.");
            return res.redirect("/login");
        }

        // Generate referral credentials if missing
        const credentials = await ensureReferralCredentials(user);

        // Safety net: pay this customer's own waiting referral reward (if any)
        try {
            await processSignupReferralReward(user._id);
        } catch (referralError) {
            console.error("[REFERRAL] Dashboard settle error:", referralError);
        }

        // Generate personal referral link
        const referralLink =
            `${req.protocol}://${req.get("host")}/refer/${credentials.referralToken}`;

        // Get customers referred by this user
        const referrals = await Referral.find({
            referrer: user._id
        })
        .populate("referredUser", "firstName lastName email")
        .sort({ createdAt: -1 });

        // Was THIS customer referred by someone? If yes, show the welcome reward
        const joinedReferral = await Referral.findOne({
            referredUser: user._id
        })
        .populate("referrer", "firstName lastName")
        .lean();

        const welcomeReward =
            joinedReferral && joinedReferral.referredRewardStatus === "CREDITED"
                ? Number(joinedReferral.referredRewardAmount) || 0
                : 0;

        // Referral statistics
        const totalReferrals = referrals.length;

        const qualifiedReferrals = referrals.filter(
            referral =>
                ["QUALIFIED", "COMPLETED"].includes(referral.status)
        ).length;

        const completedReferrals = referrals.filter(
            referral => referral.status === "COMPLETED"
        ).length;

        // Referral money this customer actually received in the wallet.
        // This is the same data the Wallet page shows, so both pages always match.
        const wallet = await getWalletByUser(user._id);

        const referralCredits = [...(wallet?.transactions || [])]
            .filter(txn =>
                txn.type === "CREDIT" &&
                String(txn.reference || "").startsWith("REFERRAL-")
            )
            .reverse();

        const totalRewards = Math.round(
            referralCredits.reduce(
                (total, txn) => total + Number(txn.amount || 0),
                0
            ) * 100
        ) / 100;

        return res.render("user/referrals", {
            user,
            referralCode: credentials.referralCode,
            referralLink,
            referrals,
            totalReferrals,
            qualifiedReferrals,
            completedReferrals,
            totalRewards,
            joinedReferral,
            welcomeReward,
            referralCredits,
            rewards: REFERRAL_REWARDS,
            rewardTrigger: REFERRAL_REWARD_TRIGGER
        });

    } catch (error) {

        console.error("Referral dashboard error:", error);

        setMessage(res, "error", "Unable to load referral dashboard.");
        return res.redirect("/");
    }
};