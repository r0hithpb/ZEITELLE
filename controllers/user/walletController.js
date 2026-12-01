import { getWalletByUser } from "../../services/walletService.js";
import { processSignupReferralReward, REFERRAL_REWARDS } from "../../services/referralService.js";

const TRANSACTIONS_PER_PAGE = 10;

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
            totalPages
        });

    } catch (error) {
        console.error("Wallet page error:", error);

        return res.status(500).send("Unable to load your wallet. Please try again.");
    }
};