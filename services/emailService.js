import nodemailer from "nodemailer";

import Order from "../models/orderModel.js";
import User from "../models/userModel.js";

// Gmail shows app passwords as "abcd efgh ijkl mnop". Spaces must be removed.
const emailPass = (process.env.EMAIL_PASS || "").replace(/\s+/g, "");

const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,

    auth: {
        user: process.env.EMAIL_USER,
        pass: emailPass
    },

    // Fail fast instead of hanging forever
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,

    // Some networks have broken IPv6 and Gmail times out. Force IPv4.
    family: 4
});

// Call once at server start to see email problems immediately in the console.
export const verifyEmailConnection = async () => {
    if (!process.env.EMAIL_USER || !emailPass) {
        console.error("EMAIL CONFIG ERROR: EMAIL_USER or EMAIL_PASS is missing in .env");
        return false;
    }

    try {
        await transporter.verify();
        console.log("Email service ready (Gmail login OK)");
        return true;
    } catch (error) {
        console.error("EMAIL CONFIG ERROR: Gmail login failed:", error.message);
        console.error("Use a Gmail App Password (needs 2-Step Verification), not your normal password.");
        return false;
    }
};


// ========================================
// OTP EMAIL (unchanged)
// ========================================

export const sendOtpEmail = async (email, otp) => {
    try {
        const info = await transporter.sendMail({
            from: `"ZEITELLE" <${process.env.EMAIL_USER}>`,
            to: email,
            subject: "Zeitelle OTP",
            text: `Your Zeitelle OTP is ${otp}`
        });

        console.log("Email delivery response:", info);
        console.log("Message ID:", info.messageId);
        console.log("Accepted:", info.accepted);
        console.log("Rejected:", info.rejected);

        return info;

    } catch (error) {
        console.error("Email sending failed:", error);
        throw error;
    }
};


// ========================================
// ORDER CONFIRMATION EMAIL
// ========================================

const BASE_URL = (process.env.BASE_URL || "http://localhost:5555")
    .replace(/\/+$/, "");

// Escape user-controlled text before placing it inside HTML
const escapeHtml = (value) =>
    String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

const money = (value) =>
    `Rs. ${Number(value || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    })}`;

const PAYMENT_METHOD_LABELS = {
    COD: "Cash on Delivery",
    WALLET: "ZEITELLE Wallet",
    RAZORPAY: "Online Payment (Razorpay)"
};

const getPaymentLabel = (order) => {
    if (
        order.paymentMethod === "RAZORPAY" &&
        Number(order.walletAmountUsed) > 0
    ) {
        return "ZEITELLE Wallet + Online Payment";
    }

    return PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod;
};

const buildOrderEmail = (order, user) => {
    const customerName = escapeHtml(
        user.firstName || order.deliveryAddress?.fullName || "Customer"
    );

    const address = order.deliveryAddress || {};

    const orderDate = new Date(order.createdAt || Date.now())
        .toLocaleDateString("en-IN", {
            day: "numeric",
            month: "long",
            year: "numeric"
        });

    const isCod = order.paymentMethod === "COD";

    // ----- Items -----
    const itemRowsHtml = order.items
        .map(item => {
            const lineTotal =
                Number(item.price) * Number(item.quantity);

            return `
                <tr>
                    <td style="padding:12px 8px;border-bottom:1px solid #eee;">
                        <strong>${escapeHtml(item.productName)}</strong><br>
                        <span style="color:#777;font-size:12px;">Case diameter: ${escapeHtml(item.size)} mm</span>
                    </td>
                    <td style="padding:12px 8px;border-bottom:1px solid #eee;text-align:center;">${Number(item.quantity)}</td>
                    <td style="padding:12px 8px;border-bottom:1px solid #eee;text-align:right;">${money(item.price)}</td>
                    <td style="padding:12px 8px;border-bottom:1px solid #eee;text-align:right;">${money(lineTotal)}</td>
                </tr>`;
        })
        .join("");

    // ----- Price summary rows -----
    const summaryRow = (label, value, bold = false) => `
        <tr>
            <td style="padding:4px 0;${bold ? "font-weight:bold;font-size:16px;" : ""}">${label}</td>
            <td style="padding:4px 0;text-align:right;${bold ? "font-weight:bold;font-size:16px;" : ""}">${value}</td>
        </tr>`;

    let summaryHtml = summaryRow("Subtotal", money(order.subtotal));

    if (Number(order.couponDiscount) > 0) {
        summaryHtml += summaryRow(
            `Coupon${order.couponCode ? ` (${escapeHtml(order.couponCode)})` : ""}`,
            `- ${money(order.couponDiscount)}`
        );
    }

    summaryHtml += summaryRow(
        "Shipping",
        Number(order.shippingCharge) > 0 ? money(order.shippingCharge) : "Free"
    );

    summaryHtml += summaryRow("Total", money(order.totalAmount), true);

    if (Number(order.taxAmount) > 0) {
        summaryHtml += `
        <tr>
            <td colspan="2" style="padding-top:2px;color:#888;font-size:12px;">
                Includes tax of ${money(order.taxAmount)}
            </td>
        </tr>`;
    }

    // ----- Split payment details -----
    let splitHtml = "";

    if (
        order.paymentMethod === "RAZORPAY" &&
        Number(order.walletAmountUsed) > 0
    ) {
        splitHtml = `
            <p style="margin:8px 0 0;color:#555;font-size:13px;">
                Paid from wallet: ${money(order.walletAmountUsed)}<br>
                Paid online: ${money(order.razorpayAmount)}
            </p>`;
    }

    const paymentNote = isCod
        ? `<p style="margin:8px 0 0;color:#555;font-size:13px;">Please keep <strong>${money(order.totalAmount)}</strong> ready to pay at the time of delivery.</p>`
        : "";

    const orderUrl = `${BASE_URL}/orders/${order._id}`;

    const html = `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#f4f4f4;font-family:Arial,Helvetica,sans-serif;color:#222;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;padding:24px 0;">
        <tr>
            <td align="center">
                <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;max-width:600px;width:100%;border-radius:6px;overflow:hidden;">

                    <tr>
                        <td style="background:#111;color:#fff;text-align:center;padding:24px;">
                            <div style="font-size:26px;letter-spacing:4px;font-weight:bold;">ZEITELLE</div>
                            <div style="font-size:11px;letter-spacing:3px;margin-top:4px;">TIMELESS ELEGANCE</div>
                        </td>
                    </tr>

                    <tr>
                        <td style="padding:28px 28px 8px;">
                            <h2 style="margin:0 0 8px;">Thank you for your order, ${customerName}!</h2>
                            <p style="margin:0;color:#555;line-height:1.5;">
                                Your order has been placed successfully. We will email you again when there is an update.
                            </p>
                        </td>
                    </tr>

                    <tr>
                        <td style="padding:16px 28px;">
                            <table width="100%" cellpadding="0" cellspacing="0" style="background:#fafafa;border:1px solid #eee;border-radius:4px;">
                                <tr>
                                    <td style="padding:14px;">
                                        <strong>Order ID:</strong> ${escapeHtml(order.orderId)}<br>
                                        <strong>Order date:</strong> ${orderDate}<br>
                                        <strong>Payment:</strong> ${escapeHtml(getPaymentLabel(order))}
                                        ${splitHtml}
                                        ${paymentNote}
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>

                    <tr>
                        <td style="padding:8px 28px;">
                            <table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;">
                                <tr style="background:#f4f4f4;">
                                    <th style="padding:10px 8px;text-align:left;">Product</th>
                                    <th style="padding:10px 8px;text-align:center;">Qty</th>
                                    <th style="padding:10px 8px;text-align:right;">Price</th>
                                    <th style="padding:10px 8px;text-align:right;">Total</th>
                                </tr>
                                ${itemRowsHtml}
                            </table>
                        </td>
                    </tr>

                    <tr>
                        <td style="padding:8px 28px 16px;">
                            <table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;">
                                ${summaryHtml}
                            </table>
                        </td>
                    </tr>

                    <tr>
                        <td style="padding:8px 28px 16px;">
                            <h3 style="margin:0 0 6px;font-size:15px;">Delivery address</h3>
                            <p style="margin:0;color:#555;line-height:1.6;font-size:14px;">
                                ${escapeHtml(address.fullName)}<br>
                                ${escapeHtml(address.street)}<br>
                                ${escapeHtml(address.city)}, ${escapeHtml(address.state)} - ${escapeHtml(address.pincode)}<br>
                                Phone: ${escapeHtml(address.phone)}
                            </p>
                        </td>
                    </tr>

                    <tr>
                        <td align="center" style="padding:8px 28px 28px;">
                            <a href="${orderUrl}"
                               style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:12px 28px;border-radius:4px;font-size:14px;">
                                View your order
                            </a>
                        </td>
                    </tr>

                    <tr>
                        <td style="background:#fafafa;text-align:center;padding:16px;color:#999;font-size:12px;">
                            This is an automated email from ZEITELLE. Please do not reply to it.
                        </td>
                    </tr>

                </table>
            </td>
        </tr>
    </table>
</body>
</html>`;

    // Plain-text version for email clients that do not show HTML
    const text = [
        `Hi ${user.firstName || "Customer"},`,
        "",
        "Thank you for your order at ZEITELLE. Your order has been placed successfully.",
        "",
        `Order ID: ${order.orderId}`,
        `Order date: ${orderDate}`,
        `Payment: ${getPaymentLabel(order)}`,
        "",
        "Items:",
        ...order.items.map(
            item =>
                `- ${item.productName} (${item.size} mm) x ${item.quantity} - ${money(Number(item.price) * Number(item.quantity))}`
        ),
        "",
        `Subtotal: ${money(order.subtotal)}`,
        ...(Number(order.couponDiscount) > 0
            ? [`Coupon discount: -${money(order.couponDiscount)}`]
            : []),
        `Shipping: ${Number(order.shippingCharge) > 0 ? money(order.shippingCharge) : "Free"}`,
        `Total: ${money(order.totalAmount)}`,
        "",
        "Delivery address:",
        `${address.fullName}, ${address.street}, ${address.city}, ${address.state} - ${address.pincode}`,
        `Phone: ${address.phone}`,
        "",
        `View your order: ${orderUrl}`
    ].join("\n");

    return { html, text };
};


/**
 * Sends the order confirmation email.
 *
 * Pass the order's MongoDB _id. The order and user are loaded fresh
 * from the database so the email always matches what was saved.
 *
 * This function NEVER throws. A mail problem (wrong password, Gmail
 * down, etc.) must not break an order that has already been placed.
 * Failures are only logged.
 */
export const sendOrderConfirmationEmail = async (orderMongoId) => {
    try {
        const order = await Order.findById(orderMongoId);

        if (!order) {
            console.error("Order email skipped: order not found", orderMongoId);
            return null;
        }

        const user = await User.findById(order.user);

        if (!user || !user.email) {
            console.error("Order email skipped: user email not found", order.orderId);
            return null;
        }

        const { html, text } = buildOrderEmail(order, user);

        const info = await transporter.sendMail({
            from: `"ZEITELLE" <${process.env.EMAIL_USER}>`,
            to: user.email,
            subject: `Order Confirmed - ${order.orderId} | ZEITELLE`,
            text,
            html
        });

        console.log(
            `Order confirmation email sent for ${order.orderId} to ${user.email}`,
            "| Accepted:", info.accepted
        );

        return info;

    } catch (error) {
        console.error("Order confirmation email failed:", error);
        return null;
    }
};


// ========================================
// CONTACT FORM EMAIL
// ========================================
export const sendContactEmail = async ({ name, email, phone, orderId, subject, message }) => {
    await transporter.sendMail({
        from: `"ZEITELLE Contact Form" <${process.env.EMAIL_USER}>`,
        to: process.env.CONTACT_RECEIVER_EMAIL || process.env.EMAIL_USER,
        replyTo: email,
        subject: `[Contact] ${subject} - ${name}`,
        text:
`Name: ${name}
Email: ${email}
Phone: ${phone || "-"}
Order ID: ${orderId || "-"}
Subject: ${subject}

Message:
${message}`
    });
};