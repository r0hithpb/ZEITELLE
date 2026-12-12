import Order from "../../models/orderModel.js";
import { setMessage, getFlash } from "../../utils/message.js";
import mongoose from "mongoose";
import Product from "../../models/productModel.js";
import User from "../../models/userModel.js";
import { confirmedOrdersFilter } from "../../services/orderVisibilityService.js";

import { creditWallet } from "../../services/walletService.js";
import { processReferralReward } from "../../services/referralService.js";
import {
    round2,
    getReturnRefundAmount,
    runRazorpayRefund
} from "../../services/refundService.js";


const approveReturnedItem = async (order, index, session) => {
    const item = order.items[index];

    // 1. Restock
    const diameter = Number(
        String(item.size || "").trim().replace(/\s*mm$/i, "")
    );

    if (!Number.isFinite(diameter)) {
        throw new Error(`Invalid case diameter for ${item.productName}.`);
    }

    const stockResult = await Product.updateOne(
        {
            _id: item.product,
            variants: { $elemMatch: { caseDiameter: diameter } }
        },
        {
            $inc: {
                stock: item.quantity,
                "variants.$.stock": item.quantity
            }
        },
        { session }
    );

    if (stockResult.modifiedCount !== 1) {
        throw new Error(`Unable to restore stock for ${item.productName}.`);
    }

    // 2. Work out the refund
    const refundAmount = getReturnRefundAmount(order, item);

    if (!(refundAmount > 0)) {
        throw new Error(`There is no amount to refund for ${item.productName}.`);
    }

    const now = new Date();

    // Approved returns are always refunded to the customer's ZEITELLE Wallet
    const destination = "WALLET";

    item.refundDestination = destination;
    item.refundAmount = refundAmount;
    item.refundInitiatedAt = now;
    item.returnDecidedAt = now;
    item.returnRejectionReason = "";

    order.refundAmount = round2(Number(order.refundAmount || 0) + refundAmount);
    order.refundReason = `Product returned: ${item.returnReason || "Return approved"}`;
    order.refundInitiatedAt = now;
    order.refundDestination = "WALLET";

    // 3a. Wallet: instant credit
    if (destination === "WALLET") {
        item.refundStatus = "PROCESSED";
        item.refundProcessedAt = now;
        item.returnStatus = "APPROVED";

        order.refundTransactions.push({
            amount: refundAmount,
            reason: order.refundReason,
            status: "PROCESSED",
            refundDestination: "WALLET",
            itemIndexes: [index],
            initiatedAt: now,
            processedAt: now
        });

        await creditWallet({
            userId: order.user,
            amount: refundAmount,
            description: `Refund for returned product in order ${order.orderId}`,
            orderId: order._id,
            reference: `RETURN:${order._id}:item:${index}`,
            session
        });

        return { refundAmount, job: null };
    }

    // 3b. Original payment method: Razorpay refund runs after the transaction
    item.refundStatus = "PENDING";
    item.returnStatus = "APPROVED";

    return {
        refundAmount,
        job: {
            orderId: order._id,
            paymentId: order.razorpayPaymentId,
            amount: refundAmount,
            reason: order.refundReason,
            receipt: order.orderId,
            itemIndexes: [index]
        }
    };
};

// Keeps the order-level refund/payment status in step with its products.
const refreshReturnRefundState = (order) => {
    const states = order.items
        .map(item => item.refundStatus)
        .filter(status => status && status !== "NOT_INITIATED");

    if (states.length === 0) return;

    order.refundStatus = states.includes("FAILED")
        ? "FAILED"
        : states.includes("PENDING")
            ? "PENDING"
            : "PROCESSED";

    const everythingSettled = order.items.every(item =>
        item.status === "CANCELLED" ||
        ["APPROVED", "COMPLETED"].includes(item.returnStatus)
    );

    if (everythingSettled && order.refundStatus !== "FAILED") {
        order.paymentStatus =
            order.refundStatus === "PROCESSED" ? "REFUNDED" : "REFUND_PENDING";
    }

    if (order.refundStatus === "PROCESSED") {
        order.refundProcessedAt = new Date();
    }
};



class OrderStatusError extends Error {}

// Reads and validates the admin's reason for rejecting a return
const readRejectionReason = (value) => {
    const reason = String(value || "").trim();

    if (!reason) {
        throw new Error("Please enter a reason for rejecting this return.");
    }

    if (reason.length > 500) {
        throw new Error("The rejection reason cannot exceed 500 characters.");
    }

    return reason;
};
// ========================================
// ADMIN: GET ALL ORDERS
// ========================================

export const getOrders = async (req, res) => {
    try {
        const limit = 5;

        const currentPage = Math.max(
            1,
            parseInt(req.query.page, 10) || 1
        );

        const search = String(req.query.search || "").trim();
        const orderStatus = String(req.query.orderStatus || "");
        const paymentStatus = String(req.query.paymentStatus || "");
        const paymentMethod = String(req.query.paymentMethod || "");
        const returnStatus = String(req.query.returnStatus || "");
        const startDate = String(req.query.startDate || "");
        const endDate = String(req.query.endDate || "");
        const sort = String(req.query.sort || "newest");

        // Hide orders whose online payment was never completed
        const filter = { ...confirmedOrdersFilter };
        const andConditions = [];

        // Search by order ID, product name, customer name or email.
        if (search) {
            const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const searchRegex = new RegExp(escapedSearch, "i");

            const matchingUsers = await User.find({
                $or: [
                    { firstName: searchRegex },
                    { lastName: searchRegex },
                    { email: searchRegex }
                ]
            }).select("_id").lean();

            andConditions.push({
                $or: [
                    { orderId: searchRegex },
                    { "items.productName": searchRegex },
                    { user: { $in: matchingUsers.map(user => user._id) } }
                ]
            });
        }

        // Filter by order status.
        const validOrderStatuses = [
            "PENDING",
            "PLACED",
            "CONFIRMED",
            "PROCESSING",
            "SHIPPED",
            "OUT_FOR_DELIVERY",
            "DELIVERED",
            "CANCELLED"
        ];

        if (validOrderStatuses.includes(orderStatus)) {
            filter.orderStatus = orderStatus;
        }

        // Filter by payment status.
        if (["PENDING", "PAID", "FAILED", "REFUNDED"].includes(paymentStatus)) {
            filter.paymentStatus = paymentStatus;
        }

        // Filter by payment method.
        if (["COD", "RAZORPAY"].includes(paymentMethod)) {
            filter.paymentMethod = paymentMethod;
        }





        // Filter by return status.
        const validReturnStatuses = [
            "REQUESTED",
            "APPROVED",
            "REJECTED",
            "COMPLETED",
            "NONE"
        ];

        if (validReturnStatuses.includes(returnStatus)) {

            if (returnStatus === "NONE") {

                andConditions.push({
                    $nor: [
                        {
                            returnStatus: {
                                $in: ["REQUESTED", "APPROVED", "REJECTED", "COMPLETED"]
                            }
                        },
                        {
                            "items.returnStatus": {
                                $in: ["REQUESTED", "APPROVED", "REJECTED", "COMPLETED"]
                            }
                        }
                    ]
                });

            } else {

                andConditions.push({
                    $or: [
                        { returnStatus },
                        { "items.returnStatus": returnStatus }
                    ]
                });

            }
        }

        const isValidDate = (value) => {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
                return false;
            }

            const [year, month, day] = value.split("-").map(Number);

            const date = new Date(Date.UTC(year, month - 1, day));

            return (
                date.getUTCFullYear() === year &&
                date.getUTCMonth() === month - 1 &&
                date.getUTCDate() === day
            );
        };

        if (startDate && !isValidDate(startDate)) {
            throw new Error("Invalid start date.");
        }

        if (endDate && !isValidDate(endDate)) {
            throw new Error("Invalid end date.");
        }

        if (startDate && endDate && startDate > endDate) {
            throw new Error("Start date cannot be later than end date.");
        }

        // Filter by date range.
        if (startDate || endDate) {
            filter.createdAt = {};

            if (startDate) {
                filter.createdAt.$gte = new Date(`${startDate}T00:00:00`);
            }

            if (endDate) {
                const end = new Date(`${endDate}T00:00:00`);
                end.setDate(end.getDate() + 1);

                filter.createdAt.$lt = end;
            }
        }


        // Apply search and return filters together.
        if (andConditions.length > 0) {
            filter.$and = andConditions;
        }

        // Sorting.
        const sortOptions = {
            newest: { createdAt: -1 },
            oldest: { createdAt: 1 },
            amountLow: { totalAmount: 1 },
            amountHigh: { totalAmount: -1 }
        };

        const selectedSort = sortOptions[sort] || sortOptions.newest;

        // Count orders.
        const [totalOrders, filteredOrders] = await Promise.all([
            Order.countDocuments(confirmedOrdersFilter),
            Order.countDocuments(filter)
        ]);

        const totalPages = Math.max(
            1,
            Math.ceil(filteredOrders / limit)
        );

        const safePage = Math.min(currentPage, totalPages);
        const skip = (safePage - 1) * limit;

        // Fetch orders.
        const orders = await Order.find(filter)
            .populate("user", "firstName lastName email")
            .sort(selectedSort)
            .skip(skip)
            .limit(limit)
            .lean();

        // Preserve query parameters for pagination.
        const queryParams = new URLSearchParams();

        if (search) queryParams.set("search", search);
        if (orderStatus) queryParams.set("orderStatus", orderStatus);
        if (paymentStatus) queryParams.set("paymentStatus", paymentStatus);
        if (paymentMethod) queryParams.set("paymentMethod", paymentMethod);
        if (returnStatus) queryParams.set("returnStatus", returnStatus);
        if (startDate) queryParams.set("startDate", startDate);
        if (endDate) queryParams.set("endDate", endDate);
        if (sort) queryParams.set("sort", sort);

        res.render("admin/orders", {
            orders,
            currentPage: safePage,
            totalPages,
            totalOrders,
            search,
            orderStatus,
            paymentStatus,
            paymentMethod,
            returnStatus,
            startDate,
            endDate,
            sort,
            queryString: queryParams.toString(),
            errorMessage: getFlash(res).error,
            successMessage: getFlash(res).success
        });

    } catch (error) {
        console.error("Error loading admin orders:", error);
        res.status(500).send("Unable to load orders.");
    }
};


// ========================================
// ADMIN: UPDATE ORDER STATUS
// ========================================

const adminOrderStatuses = [
    "PENDING",
    "SHIPPED",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED"
];







// ========================================
// ADMIN: GET ORDER DETAILS
// ========================================


export const getOrderDetails = async (req, res) => {
    try {
        console.log("\n========== ADMIN ORDER DETAILS ==========");
        console.log("Route reached successfully");
        console.log("Order ID:", req.params.id);

        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            console.log("Invalid MongoDB ObjectId");
            return res.status(404).send("Order not found.");
        }

        console.log("Order ID is valid");

        const order = await Order.findById(id)
            .populate("user", "firstName lastName email phone")
            .lean();

        console.log("Database query completed");
        console.log("Order found:", Boolean(order));

        if (!order) {
            return res.status(404).send("Order not found.");
        }

        console.log("Order reference:", order.orderId);
        console.log("Customer:", order.user);
        console.log("Items:", order.items?.length);

        console.log("Rendering admin/orderDetails.ejs...");

        res.render("admin/orderDetails", {
            order,
            successMessage: getFlash(res).success,
            errorMessage: getFlash(res).error
        }, (error, html) => {

            if (error) {
                console.error("EJS RENDER ERROR:", error);
                return res.status(500).send("Unable to render order details.");
            }

            console.log("EJS rendered successfully");
            console.log("========================================\n");

            return res.send(html);
        });

    } catch (error) {
        console.error("Error loading admin order details:", error);
        res.status(500).send("Unable to load order details.");
    }
};






export const updateOrderStatus = async (req, res) => {

    const page = Math.max(
        1,
        parseInt(req.body.page, 10) || 1
    );



    // Preserve search, filters and sorting.
    const allowedQueryKeys = [
        ["search", "search"],
        ["filterOrderStatus", "orderStatus"],
        ["paymentStatus", "paymentStatus"],
        ["paymentMethod", "paymentMethod"],
        ["returnStatus", "returnStatus"],
        ["startDate", "startDate"],
        ["endDate", "endDate"],
        ["sort", "sort"]
    ];

    const queryParams = new URLSearchParams();

    for (const [bodyKey, queryKey] of allowedQueryKeys) {
        const value = String(req.body[bodyKey] || "").trim();

        if (value) {
            queryParams.set(queryKey, value);
        }
    }


    // Build a safe redirect URL.
    const redirectToOrders = (extraParams = {}) => {
        const params = new URLSearchParams(queryParams);

        for (const [key, value] of Object.entries(extraParams)) {

            // Messages travel in a one-time cookie, never in the URL
            if (key === "error" || key === "success") {
                setMessage(res, key, value);
                continue;
            }

            params.set(key, value);
        }

        params.set("page", String(page));

        return `/admin/orders?${params.toString()}`;
    };

    const session = await mongoose.startSession();

    const refundJobs = [];

    try {
        const { id } = req.params;
        const newStatus = String(req.body.orderStatus || "").trim();

        // Validate order ID.
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.redirect(
                redirectToOrders({
                    error: "Invalid order."
                })
            );
        }

        // Validate new status.
        if (!adminOrderStatuses.includes(newStatus)) {
            return res.redirect(
                redirectToOrders({
                    error: "Invalid order status."
                })
            );
        }
        refundJobs.length = 0; 


        await session.withTransaction(async () => {

            const order = await Order.findById(id).session(session);

            if (!order) {
                throw new Error("Order not found.");
            }

            // Prevent updating cancelled orders.
            if (order.orderStatus === "CANCELLED") {
                throw new Error(
                    "This order has already been cancelled. You cannot update its status."
                );
            }

            // Prevent moving delivered orders backwards.
            if (
                order.orderStatus === "DELIVERED" &&
                newStatus !== "DELIVERED"
            ) {
                throw new Error(
                    "A delivered order cannot move to an earlier status."
                );
            }

            // Admin cancellation.
            if (newStatus === "CANCELLED") {

                if (order.paymentStatus === "PAID") {
                    throw new Error(
                        "This order has been paid. Process the refund before cancelling it."
                    );
                }

                const activeItems = order.items.filter(
                    item => item.status !== "CANCELLED"
                );

                if (activeItems.length === 0) {
                    throw new Error(
                        "This order has no active products to cancel."
                    );
                }

                // Restore stock for every active item.
                for (const item of activeItems) {

                    const diameter = Number(
                        String(item.size || "")
                            .trim()
                            .replace(/\s*mm$/i, "")
                    );

                    if (!Number.isFinite(diameter)) {
                        throw new Error(
                            `Invalid case diameter for ${item.productName}.`
                        );
                    }

                    const stockResult = await Product.updateOne(
                        {
                            _id: item.product,
                            variants: {
                                $elemMatch: {
                                    caseDiameter: diameter
                                }
                            }
                        },
                        {
                            $inc: {
                                stock: item.quantity,
                                "variants.$.stock": item.quantity
                            }
                        },
                        { session }
                    );

                    if (stockResult.modifiedCount !== 1) {
                        throw new Error(
                            `Unable to restore stock for ${item.productName}.`
                        );
                    }

                    item.status = "CANCELLED";
                }
            }

            order.orderStatus = newStatus;

            await order.save({ session });
        });

        // A reward problem must never block the status update.
        if (newStatus === "DELIVERED") {
            try {
                await processReferralReward(id);
            } catch (referralError) {
                console.error("Referral reward error:", referralError);
            }
        }

        // Successful update: return to the same filtered page.
        return res.redirect(
            redirectToOrders({
                success: "Order status updated successfully."
            })
        );

} catch (error) {

    const isExpected = error instanceof OrderStatusError;

    if (!isExpected) {
        console.error("Admin order status update error:", error);
    }

    return res.redirect(
        redirectToOrders({
            error: isExpected
                ? error.message
                : "Unable to update order status."
        })
    );
}
}



// ========================================
// ADMIN: APPROVE / REJECT ENTIRE ORDER RETURN
// ========================================

export const updateEntireOrderReturn = async (req, res) => {

    const { id } = req.params;
    const decision = String(req.body.decision || "").trim().toUpperCase();

    const redirectToDetails = (messageType, message) => {
        // Messages travel in a one-time cookie, never in the URL
        setMessage(res, messageType, message);

        return `/admin/orders/${id}`;
    };

    const session = await mongoose.startSession();

    try {

        if (!mongoose.Types.ObjectId.isValid(id)) {
            setMessage(res, "error", "Invalid order.");

            return res.redirect("/admin/orders");
        }

        if (!["APPROVED", "REJECTED"].includes(decision)) {
            return res.redirect(
                redirectToDetails("error", "Invalid return decision.")
            );
        }

        await session.withTransaction(async () => {

            const order = await Order.findById(id).session(session);

            if (!order) {
                throw new Error("Order not found.");
            }

            // This handler is only for whole-order return requests.
            if (order.returnStatus !== "REQUESTED") {
                throw new Error(
                    "This order does not have a pending entire-order return request."
                );
            }

            const requestedItems = order.items.filter(item =>
                item.status !== "CANCELLED" &&
                item.returnStatus === "REQUESTED"
            );

            if (requestedItems.length === 0) {
                throw new Error(
                    "No pending product return requests were found."
                );
            }

            if (decision === "APPROVED") {

                // Restock and refund every product in the request
                for (const item of requestedItems) {
                    const index = order.items.indexOf(item);
                    const result = await approveReturnedItem(order, index, session);

                    if (result.job) {
                        refundJobs.push(result.job);
                    }
                }

                order.returnStatus = "APPROVED";
                order.returnDecidedAt = new Date();
                order.returnRejectionReason = "";
                refreshReturnRefundState(order);

            } else {

                const rejectionReason = readRejectionReason(req.body.rejectionReason);
                const decidedAt = new Date();

                // Update only the items belonging to this whole-order request.
                for (const item of requestedItems) {
                    item.returnStatus = decision;
                    item.returnRejectionReason = rejectionReason;
                    item.returnDecidedAt = decidedAt;
                }

                order.returnStatus = decision;
                order.returnRejectionReason = rejectionReason;
                order.returnDecidedAt = decidedAt;
            }

            await order.save({ session });
            });

            // Razorpay refunds are sent only after the approval is safely saved
            for (const job of refundJobs) {
                await runRazorpayRefund(job);
            }

        return res.redirect(
            redirectToDetails(
                "success",
                `Entire order return ${decision.toLowerCase()} successfully.`
            )
        );

    } catch (error) {

        console.error("Entire order return decision error:", error);

        return res.redirect(
            redirectToDetails(
                "error",
                error.message || "Unable to update the return request."
            )
        );

    } finally {
        await session.endSession();
    }
};


// ========================================
// ADMIN: APPROVE / REJECT INDIVIDUAL ITEM RETURN
// ========================================

export const updateOrderItemReturn = async (req, res) => {

    const { id, itemIndex } = req.params;
    const decision = String(req.body.decision || "").trim().toUpperCase();

    const redirectToDetails = (messageType, message) => {
        // Messages travel in a one-time cookie, never in the URL
        setMessage(res, messageType, message);

        return `/admin/orders/${id}`;
    };

    const session = await mongoose.startSession();
    const refundJobs = [];

    try {

        if (!mongoose.Types.ObjectId.isValid(id)) {
            setMessage(res, "error", "Invalid order.");

            return res.redirect("/admin/orders");
        }

        if (
            !/^\d+$/.test(String(itemIndex)) ||
            !["APPROVED", "REJECTED"].includes(decision)
        ) {
            return res.redirect(
                redirectToDetails("error", "Invalid return decision.")
            );
        }

        await session.withTransaction(async () => {

            const order = await Order.findById(id).session(session);

            if (!order) {
                throw new Error("Order not found.");
            }

            // Do not allow an individual decision on a whole-order request.
            if (order.returnStatus === "REQUESTED") {
                throw new Error(
                    "This is an entire-order return request. Use the order-level decision instead."
                );
            }

            const index = Number(itemIndex);

            if (
                !Number.isInteger(index) ||
                index < 0 ||
                index >= order.items.length
            ) {
                throw new Error("Invalid product in this order.");
            }

            const item = order.items[index];

            if (!item || item.status === "CANCELLED") {
                throw new Error(
                    "This product is not eligible for a return decision."
                );
            }

            if (item.returnStatus !== "REQUESTED") {
                throw new Error(
                    "This product does not have a pending return request."
                );
            }

            if (decision === "APPROVED") {

                // Restock and refund this product
                const result = await approveReturnedItem(order, index, session);

                if (result.job) {
                    refundJobs.push(result.job);
                }

                refreshReturnRefundState(order);

            } else {

                // Update only this product's return status.
                item.returnRejectionReason = readRejectionReason(req.body.rejectionReason);
                item.returnStatus = decision;
                item.returnDecidedAt = new Date();
            }

            await order.save({ session });
            });

            // Razorpay refunds are sent only after the approval is safely saved
            for (const job of refundJobs) {
                await runRazorpayRefund(job);
            }



        return res.redirect(
            redirectToDetails(
                "success",
                `Product return ${decision.toLowerCase()} successfully.`
            )
        );

    } catch (error) {

        console.error("Individual item return decision error:", error);

        return res.redirect(
            redirectToDetails(
                "error",
                error.message || "Unable to update the product return request."
            )
        );

    } finally {
        await session.endSession();
    }
};