import { getWalletByUser } from "../../services/walletService.js";

const TRANSACTIONS_PER_PAGE = 10;

// ========================================
// USER: WALLET PAGE
// ========================================

export const getWalletPage = async (req, res) => {
    try {
        const wallet = await getWalletByUser(req.userId);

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