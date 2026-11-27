const round2 = (value) => Math.round(Number(value) * 100) / 100;

// Splits an order total between the wallet and Razorpay.
// Razorpay cannot charge less than Rs 1, so the online part is at least Rs 1.
export const calculateWalletSplit = (totalAmount, walletBalance) => {
    const total = round2(totalAmount);
    const balance = Math.max(0, round2(walletBalance || 0));

    if (balance <= 0) {
        return { walletAmount: 0, onlineAmount: total, coversFully: false };
    }

    if (balance >= total) {
        return { walletAmount: total, onlineAmount: 0, coversFully: true };
    }

    let walletAmount = balance;
    let onlineAmount = round2(total - walletAmount);

    if (onlineAmount < 1) {
        onlineAmount = 1;
        walletAmount = round2(total - 1);
    }

    return { walletAmount, onlineAmount, coversFully: false };
};

// Amount that Razorpay is expected to collect for an order
export const getOnlineAmount = (order) => {
    const online = Number(order.razorpayAmount) || 0;
    return online > 0 ? round2(online) : round2(order.totalAmount);
};