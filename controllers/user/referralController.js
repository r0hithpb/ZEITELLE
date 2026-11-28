import User from "../../models/userModel.js";
import { setMessage } from "../../utils/message.js";
import Referral from "../../models/referralModel.js";
import {
    ensureReferralCredentials,
    REFERRAL_REWARDS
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

        // Generate personal referral link
        const referralLink =
            `${req.protocol}://${req.get("host")}/refer/${credentials.referralToken}`;

        // Get customers referred by this user
        const referrals = await Referral.find({
            referrer: user._id
        })
        .populate("referredUser", "firstName lastName email")
        .sort({ createdAt: -1 });

        // Referral statistics
        const totalReferrals = referrals.length;

        const qualifiedReferrals = referrals.filter(
            referral =>
                ["QUALIFIED", "COMPLETED"].includes(referral.status)
        ).length;

        const completedReferrals = referrals.filter(
            referral => referral.status === "COMPLETED"
        ).length;

        const totalRewards = referrals.reduce(
            (total, referral) => {
                if (referral.referrerRewardStatus === "CREDITED") {
                    total += referral.referrerRewardAmount;
                }

                return total;
            },
            0
        );

        return res.render("user/referrals", {
            user,
            referralCode: credentials.referralCode,
            referralLink,
            referrals,
            totalReferrals,
            qualifiedReferrals,
            completedReferrals,
            totalRewards,
            rewards: REFERRAL_REWARDS
        });

    } catch (error) {

        console.error("Referral dashboard error:", error);

        setMessage(res, "error", "Unable to load referral dashboard.");
        return res.redirect("/");
    }
};