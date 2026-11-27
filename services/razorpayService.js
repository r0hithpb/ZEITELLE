import "dotenv/config";
import Razorpay from "razorpay";

const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET
});

// amount is in rupees; Razorpay needs paise
export const createRazorpayOrder = async (amount, receiptId) => {
    console.log(
        "Creating Razorpay order. Rupees:",
        amount,
        "Paise:",
        Math.round(Number(amount) * 100)
    );

    try {
        return await razorpay.orders.create({
            amount: Math.round(Number(amount) * 100),
            currency: "INR",
            receipt: String(receiptId).slice(0, 40)
        });
    } catch (error) {
        console.error("RAZORPAY API ERROR:", JSON.stringify(error, null, 2));
        throw error;
    }
};


// Initiate a refund for a captured Razorpay payment
export const refundRazorpayPayment = async (
    paymentId,
    amount,
    receiptId,
    reason = "Order processing failed"
) => {
    try {
        const refund = await razorpay.payments.refund(paymentId, {
            amount: Math.round(Number(amount) * 100),
            speed: "normal",
            receipt: String(receiptId).slice(0, 40),
            notes: {
                reason
            }
        });

        console.log("Razorpay refund initiated:", refund.id);

        return refund;

    } catch (error) {
        console.error(
            "RAZORPAY REFUND ERROR:",
            error.error || error.message || error
        );

        throw error;
    }
};

// Fetch the current state of a refund (used to move PENDING refunds to PROCESSED)
export const fetchRazorpayRefund = async (refundId) => {
    return await razorpay.refunds.fetch(refundId);
};

export default razorpay;