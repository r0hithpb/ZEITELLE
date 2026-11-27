import Order from "../models/orderModel.js";
import { refundRazorpayPayment } from "./razorpayService.js";
import { getOnlineAmount } from "./splitPaymentService.js";

export const round2 = (value) => Math.round(Number(value) * 100) / 100;

// Share of the order's coupon discount that belongs to one product
export const getItemCouponShare = (order, itemTotal) => {
    const subtotalBefore = Number(order.subtotal) || itemTotal;
    const couponBefore = Number(order.couponDiscount) || 0;

    return couponBefore > 0 && subtotalBefore > 0
        ? round2(couponBefore * itemTotal / subtotalBefore)
        : 0;
};

// Amount to refund for one returned product:
export const getReturnRefundAmount = (order, item) => {
    const itemTotal = Number(item.price) * Number(item.quantity);
    const share = round2(itemTotal - getItemCouponShare(order, itemTotal));

    const alreadyRefundedForReturns = order.items.reduce((sum, orderItem) => {
        const isReturnRefund =
            orderItem.status !== "CANCELLED" &&
            ["APPROVED", "COMPLETED"].includes(orderItem.returnStatus) &&
            orderItem.refundStatus !== "NOT_INITIATED";

        return isReturnRefund
            ? sum + (Number(orderItem.refundAmount) || 0)
            : sum;
    }, 0);

    const remaining = round2(Number(order.totalAmount) - alreadyRefundedForReturns);

    return Math.max(0, Math.min(share, remaining));
};

// A failed refund is flagged on the order; it never undoes the approval.
export const runRazorpayRefund = async (job) => {
    if (!job) return;

    const { orderId, paymentId, amount, reason, receipt, itemIndexes } = job;

    try {
        if (!paymentId) {
            throw new Error("Missing Razorpay payment ID.");
        }

        const refund = await refundRazorpayPayment(paymentId, amount, receipt, reason);

        const processed = refund.status === "processed";
        const now = new Date();
        const status = processed ? "PROCESSED" : "PENDING";

        const set = {
            razorpayRefundId: refund.id,
            refundStatus: status,
            refundProcessedAt: processed ? now : null
        };

        for (const index of itemIndexes) {
            set[`items.${index}.refundStatus`] = status;
            set[`items.${index}.razorpayRefundId`] = refund.id;
            set[`items.${index}.refundProcessedAt`] = processed ? now : null;
        }

        await Order.updateOne(
            { _id: orderId },
            {
                $set: set,
                $push: {
                    refundTransactions: {
                        razorpayRefundId: refund.id,
                        amount,
                        reason,
                        status,
                        refundDestination: "ORIGINAL",
                        itemIndexes,
                        initiatedAt: now,
                        processedAt: processed ? now : null
                    }
                }
            }
        );

    } catch (error) {
        console.error("Return refund error:", error?.error || error);

        const set = {
            refundStatus: "FAILED",
            refundReason: `Automatic refund failed: ${error?.error?.description || error.message || "Unknown error"}`
        };

        for (const index of itemIndexes) {
            set[`items.${index}.refundStatus`] = "FAILED";
        }

        try {
            await Order.updateOne({ _id: orderId }, { $set: set });
        } catch (updateError) {
            console.error("Unable to record refund failure:", updateError);
        }
    }
};

// Razorpay captured the money but the order could not be completed
// (for example the wallet balance changed or stock ran out).
// Refunds ONLY the Razorpay part; a wallet part was never debited because
// its transaction was rolled back.
// Returns { completed: true } when the order actually finished,
// otherwise { completed: false, message }.
export const refundFailedCapture = async (orderId, paymentId) => {
    const latest = await Order.findById(orderId);

    if (!latest) {
        return { completed: false, message: "Order not found." };
    }

    if (latest.paymentStatus === "PAID" && latest.razorpayPaymentId === paymentId) {
        return { completed: true };
    }

    const amount = getOnlineAmount(latest);
    const reason = "Order processing failed after payment capture.";

    // Claim the refund so it can never be requested twice
    const claimed = await Order.findOneAndUpdate(
        { _id: orderId, paymentStatus: "PENDING", refundStatus: "NOT_INITIATED" },
        {
            $set: {
                paymentStatus: "REFUND_PENDING",
                razorpayPaymentId: paymentId,
                refundStatus: "PENDING",
                refundAmount: amount,
                refundReason: reason,
                refundInitiatedAt: new Date()
            }
        },
        { new: true }
    );

    if (!claimed) {
        return {
            completed: false,
            message: "Your payment was captured. A refund is already in progress or needs attention. Please contact support if it does not update."
        };
    }

    try {
        const refund = await refundRazorpayPayment(paymentId, amount, claimed.orderId, reason);
        const processed = refund.status === "processed";

        await Order.updateOne(
            { _id: orderId },
            {
                $set: {
                    razorpayRefundId: refund.id,
                    refundStatus: processed ? "PROCESSED" : "PENDING",
                    paymentStatus: processed ? "REFUNDED" : "REFUND_PENDING",
                    refundProcessedAt: processed ? new Date() : null
                }
            }
        );

        return {
            completed: false,
            message: processed
                ? "Payment was captured, but the order could not be completed. Your online payment has been refunded."
                : "Payment was captured, but the order could not be completed. Your refund has been initiated."
        };

    } catch (error) {
        console.error("Automatic refund error:", error?.error || error);

        await Order.updateOne(
            { _id: orderId },
            {
                $set: {
                    refundStatus: "FAILED",
                    refundReason: "Automatic refund failed: " + (error?.error?.description || error.message || "Unknown error")
                }
            }
        );

        return {
            completed: false,
            message: "Your payment was captured, but the automatic refund failed. Please contact customer support."
        };
    }
};