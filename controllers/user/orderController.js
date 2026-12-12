import mongoose from "mongoose";
import Product from "../../models/productModel.js";
import User from "../../models/userModel.js";
import Order from "../../models/orderModel.js";

import {
    validateAndCalculateCoupon,
    recordCouponUsage,
    getAvailableCoupons
} from "../../services/couponService.js";

import { calculateOrderPricing } from "../../services/orderPricingService.js";
import {
    applyOfferToSingleItem,
    buildOrderItemPriceFields
} from "../../services/orderOfferService.js";

import {
    getWalletByUser,
    debitWallet,
    creditWallet
} from "../../services/walletService.js";

import { calculateWalletSplit, getOnlineAmount } from "../../services/splitPaymentService.js";
import { refundFailedCapture } from "../../services/refundService.js";

import Cart from "../../models/cartModel.js";
import { generateOrderId } from "../../services/orderIdService.js";
import { generateInvoicePdf } from "../../services/invoiceService.js";
import { confirmedOrdersFilter } from "../../services/orderVisibilityService.js";
import { sendOrderConfirmationEmail } from "../../services/emailService.js";

import { createRazorpayOrder, refundRazorpayPayment, fetchRazorpayRefund } from "../../services/razorpayService.js";
import crypto from "crypto";
import razorpay from "../../services/razorpayService.js";
import { stockMessage, availableUnits } from "../../utils/stockMessage.js";




const cancellationReasons = [
    "Changed my mind",
    "Ordered by mistake",
    "Found a better price",
    "Delivery time is too long",
    "Payment issue",
    "Other"
];



const returnReasons = [
    "Product received damaged",
    "Wrong product received",
    "Product is defective or not working",
    "Product does not match the description",
    "Size or fit issue",
    "Quality is not as expected",
    "Other"
];


// Shows the 404 "Order Not Found" page
const renderOrderNotFound = (res) =>
    res.status(404).render("user/orderNotFound");

const getSingleCouponCode = (couponCode) => {
    if (couponCode === undefined || couponCode === null || couponCode === "") {
        return "";
    }

    if (typeof couponCode !== "string") {
        throw new Error("Only one coupon can be applied per order.");
    }

    return couponCode.trim().toUpperCase();
};

// Where the customer wants the refund: back to the original payment
const parseRefundDestination = (value) =>
    String(value || "").trim().toUpperCase() === "WALLET" ? "WALLET" : "ORIGINAL";

const canRequestReturn = (item) => {
    return (
        item.status !== "CANCELLED" &&
        ["NONE", undefined, null].includes(item.returnStatus)
    );
};




// BUY NOW CHECKOUT PAGE
export const getBuyNowCheckout = async (req, res) => {
    try {
        const { productId, size, quantity } = req.query;

        // Validate product ID
        if (!mongoose.Types.ObjectId.isValid(productId)) {
            return res.status(400).send("Invalid product.");
        }

        // Validate quantity
        const selectedQuantity = Number(quantity);

        if (
            !Number.isInteger(selectedQuantity) ||
            selectedQuantity < 1
        ) {
            return res.status(400).send("Invalid quantity.");
        }

        // Normalize selected case diameter
        const selectedDiameter = Number(
            String(size || "").trim().replace(/\s*mm$/i, "")
        );

        if (
            !Number.isFinite(selectedDiameter) ||
            selectedDiameter < 1 ||
            selectedDiameter > 100
        ) {
            return res.status(400).send("Please select a valid case diameter.");
        }

        // Fetch only the selected product
        const product = await Product.findOne({
            _id: productId,
            isDeleted: false
        });

        if (!product) {
            return res.status(404).send("Product is unavailable.");
        }

        // Find the selected variant
        const selectedVariant = (product.variants || []).find(
            variant =>
                Number(variant.caseDiameter) === selectedDiameter
        );

        if (!selectedVariant) {
            return res.status(400).send("Selected case diameter is unavailable.");
        }

        // Check stock for the selected variant
        const availableStock = Number(selectedVariant.stock) || 0;

        if (availableStock <= 0) {
            return res.status(400).send(
                stockMessage({
                    productName: product.productName,
                    diameter: selectedDiameter,
                    available: availableStock
                })
            );
        }

        if (selectedQuantity > availableStock) {
            return res.status(400).send(
                stockMessage({
                    productName: product.productName,
                    diameter: selectedDiameter,
                    available: availableStock
                })
            );
        }

        // Fetch logged-in user
        const user = await User.findById(req.userId);

        if (!user) {
            return res.status(404).send("User not found.");
        }

        // Select default address, or first available address
        const selectedAddress =
            user.address.find(address => address.isDefault) ||
            user.address[0] ||
            null;

        // Apply the best active offer (larger of product / category offer)
        const buyNowItem = await applyOfferToSingleItem(product, selectedQuantity);

        // Create a single-product checkout item
        const items = [
            {
                ...buyNowItem,
                size: String(selectedDiameter)
            }
        ];


        const pricing = calculateOrderPricing(
            [buyNowItem],
            0
        );

        // Fetch only coupons this customer can currently use
        const availableCoupons = await getAvailableCoupons(
            req.userId,
            pricing.subtotal
        );

        const cartTotal = pricing.subtotal;


        // Render separate Buy Now checkout page
        return res.render("user/buyNowCheckout", {
            user,
            items,
            cartTotal,
            pricing,
            selectedAddress,
            availableCoupons
        });

    } catch (error) {
        console.error("Buy Now checkout error:", error);
        return res.status(500).send("Unable to load checkout page.");
    }
};







// ========================================
// APPLY COUPON: BUY NOW CHECKOUT
// ========================================

export const applyBuyNowCoupon = async (req, res) => {
    try {
        const {
            productId,
            size,
            quantity,
            couponCode
        } = req.body;

        // 1. Validate product ID
        if (!mongoose.Types.ObjectId.isValid(productId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product."
            });
        }

        // 2. Validate quantity
        const selectedQuantity = Number(quantity);

        if (
            !Number.isSafeInteger(selectedQuantity) ||
            selectedQuantity < 1
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid quantity."
            });
        }

        // 3. Validate case diameter
        const selectedDiameter = Number(
            String(size || "").trim().replace(/\s*mm$/i, "")
        );

        if (
            !Number.isFinite(selectedDiameter) ||
            selectedDiameter < 1 ||
            selectedDiameter > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid case diameter."
            });
        }

        // 4. Validate coupon code
        const normalizedCode = getSingleCouponCode(couponCode);

        if (!normalizedCode) {
            return res.status(400).json({
                success: false,
                message: "Please enter a coupon code."
            });
        }

        // 5. Fetch product
        const product = await Product.findOne({
            _id: productId,
            isDeleted: false
        });

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product is unavailable."
            });
        }

        // 6. Verify selected variant
        const variant = (product.variants || []).find(
            item => Number(item.caseDiameter) === selectedDiameter
        );

        if (!variant) {
            return res.status(400).json({
                success: false,
                message: "Selected case diameter is unavailable."
            });
        }

        // 7. Verify stock
        if (
            Number(product.stock) < selectedQuantity ||
            Number(variant.stock) < selectedQuantity
        ) {
            return res.status(400).json({
                success: false,
                message: stockMessage({
                    productName: product.productName,
                    diameter: selectedDiameter,
                    available: availableUnits(product, variant)
                })
            });
        }

        // 8. Calculate product subtotal using the order pricing service
        //    (after the best active offer)
        const buyNowItem = await applyOfferToSingleItem(product, selectedQuantity);

        const basePricing = calculateOrderPricing(
            [buyNowItem],
            0
        );

        // 9. Validate coupon
        const couponResult = await validateAndCalculateCoupon(
            normalizedCode,
            req.userId,
            basePricing.subtotal
        );

        // 10. Calculate updated pricing
        const pricing = calculateOrderPricing(
            [buyNowItem],
            couponResult.couponDiscount
        );

        // 11. Return successful coupon result
        return res.status(200).json({
            success: true,
            message: "Coupon applied successfully.",
            couponCode: couponResult.coupon.code,
            couponDiscount: couponResult.couponDiscount,
            pricing
        });

    } catch (error) {
        console.error("Apply Buy Now coupon error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Unable to apply coupon."
        });
    }
};





// VALIDATE BUY NOW CHECKOUT AND CONTINUE
export const continueBuyNowCheckout = async (req, res) => {
    try {
        const { productId, size, quantity, selectedAddress, couponCode } = req.body;

        const normalizedCouponCode = getSingleCouponCode(couponCode);

        // Validate product ID
        if (!mongoose.Types.ObjectId.isValid(productId)) {
            return res.status(400).send("Invalid product.");
        }

        // Validate quantity
        const selectedQuantity = Number(quantity);

        if (!Number.isInteger(selectedQuantity) || selectedQuantity < 1) {
            return res.status(400).send("Invalid quantity.");
        }

        // Validate case diameter
        const selectedDiameter = Number(
            String(size || "").trim().replace(/\s*mm$/i, "")
        );

        if (!Number.isFinite(selectedDiameter)) {
            return res.status(400).send("Invalid case diameter.");
        }

        // Fetch product again from database
        const product = await Product.findOne({
            _id: productId,
            isDeleted: false
        });

        if (!product) {
            return res.status(404).send("Product is unavailable.");
        }

        // Verify selected variant
        const variant = (product.variants || []).find(
            item => Number(item.caseDiameter) === selectedDiameter
        );

        if (!variant) {
            return res.status(400).send("Selected case diameter is unavailable.");
        }

        // Verify stock
        const availableStock = Number(variant.stock) || 0;

        if (availableStock < selectedQuantity) {
            return res.status(400).send(
                stockMessage({
                    productName: product.productName,
                    diameter: selectedDiameter,
                    available: availableStock
                })
            );
        }

        // Fetch logged-in user
        const user = await User.findById(req.userId);

        if (!user) {
            return res.status(404).send("User not found.");
        }

        // Verify selected address belongs to this user
        const address = user.address.id(selectedAddress);

        if (!address) {
            return res.status(400).send("Please select a valid delivery address.");
        }

        // Apply the best active offer (larger of product / category offer)
        const buyNowItem = await applyOfferToSingleItem(product, selectedQuantity);

        // Prepare checkout information
        const checkoutItem = {
            ...buyNowItem,
            size: String(selectedDiameter)
        };


        // Validate coupon if the user entered one
        let appliedCoupon = null;
        let couponDiscount = 0;

        if (normalizedCouponCode) {
    const basePricing = calculateOrderPricing(
        [buyNowItem],
        0
    );

        const couponResult = await validateAndCalculateCoupon(
            normalizedCouponCode,
            req.userId,
            basePricing.subtotal
        );

            appliedCoupon = couponResult.coupon;
            couponDiscount = couponResult.couponDiscount;
        }

        // Calculate complete order pricing including coupon discount
        const pricing = calculateOrderPricing(
            [buyNowItem],
            couponDiscount
        );

        const totalAmount = pricing.totalAmount;

        // Fetch the user's current ZEITELLE wallet balance
        const wallet = await getWalletByUser(req.userId);
        const walletBalance = Number(wallet?.balance || 0);

        return res.render("user/buyNowPayment", {
            user,
            item: checkoutItem,
            address,
            totalAmount,
            pricing,
            walletBalance,
            appliedCoupon: appliedCoupon
                ? {
                    _id: appliedCoupon._id,
                    code: appliedCoupon.code
                }
                : null
        });

            } catch (error) {
                console.error("Buy Now submission error:", error);
                return res.status(500).send("Unable to continue checkout.");
            }
        };




// ========================================
// PLACE BUY NOW COD ORDER
// ========================================


export const placeBuyNowCodOrder = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const {
            productId,
            size,
            quantity,
            selectedAddress,
            couponCode
        } = req.body;

        const normalizedCouponCode = getSingleCouponCode(couponCode);

        // 1. Validate product ID
        if (!mongoose.Types.ObjectId.isValid(productId)) {
            return res.status(400).send("Invalid product.");
        }

        // 2. Validate quantity
        const selectedQuantity = Number(quantity);

        if (
            !Number.isSafeInteger(selectedQuantity) ||
            selectedQuantity < 1
        ) {
            return res.status(400).send("Invalid quantity.");
        }

        // 3. Validate case diameter
        const selectedDiameter = Number(
            String(size || "").trim().replace(/\s*mm$/i, "")
        );

        if (
            !Number.isFinite(selectedDiameter) ||
            selectedDiameter < 1 ||
            selectedDiameter > 100
        ) {
            return res.status(400).send("Invalid case diameter.");
        }

        // 4. Fetch logged-in user
        const user = await User.findById(req.userId);

        if (!user) {
            return res.status(404).send("User not found.");
        }

        // 5. Validate delivery address
        const address = user.address.id(selectedAddress);

        if (!address) {
            return res.status(400).send(
                "Please select a valid delivery address."
            );
        }

        // 6. Fetch latest product details
        const product = await Product.findOne({
            _id: productId,
            isDeleted: false
        });

        if (!product) {
            return res.status(404).send("Product is unavailable.");
        }

        // 7. Validate selected variant
        const variant = (product.variants || []).find(
            item => Number(item.caseDiameter) === selectedDiameter
        );

        if (!variant) {
            return res.status(400).send(
                "Selected case diameter is unavailable."
            );
        }

        if (
            Number(product.stock) < selectedQuantity ||
            Number(variant.stock) < selectedQuantity
        ) {
            return res.status(400).send(
                stockMessage({
                    productName: product.productName,
                    diameter: selectedDiameter,
                    available: availableUnits(product, variant)
                })
            );
        }

        // Latest offer price (larger of product / category offer)
        const buyNowItem = await applyOfferToSingleItem(product, selectedQuantity);

        // 8. Validate coupon again using the latest database details
        let appliedCoupon = null;
        let couponDiscount = 0;

        if (normalizedCouponCode) {
            const basePricing = calculateOrderPricing(
                [buyNowItem],
                0
            );

            const couponResult = await validateAndCalculateCoupon(
                normalizedCouponCode,
                req.userId,
                basePricing.subtotal
            );

            appliedCoupon = couponResult.coupon;
            couponDiscount = couponResult.couponDiscount;
        }

        // 9. Calculate latest pricing
        const pricing = calculateOrderPricing(
            [buyNowItem],
            couponDiscount
        );

        const orderId = await generateOrderId();

        // 10. Create order document
        const order = new Order({
            orderId,
            user: req.userId,

            items: [
                {
                    product: product._id,
                    productName: product.productName,
                    image: product.image?.[0] || "",
                    ...buildOrderItemPriceFields(buyNowItem.offerPricing),
                    quantity: selectedQuantity,
                    size: String(selectedDiameter)
                }
            ],

            deliveryAddress: {
                fullName: address.fullName,
                street: address.street,
                city: address.city,
                state: address.state,
                pincode: address.pincode,
                phone: address.phone
            },

            originalTotal: pricing.originalTotal,
            subtotal: pricing.subtotal,
            discount: pricing.discount,
            taxAmount: pricing.taxAmount,
            shippingCharge: pricing.shippingCharge,
            totalAmount: pricing.totalAmount,

            coupon: appliedCoupon ? appliedCoupon._id : null,
            couponCode: appliedCoupon ? appliedCoupon.code : "",
            couponDiscount,

            checkoutType: "BUY_NOW",
            paymentMethod: "COD",
            paymentStatus: "PENDING",
            orderStatus: "PLACED"
        });

        // 11. Save order, deduct stock and record coupon usage
        // All three operations succeed or fail together.
        await session.withTransaction(async () => {

            const stockResult = await Product.updateOne(
                {
                    _id: product._id,
                    isDeleted: false,
                    stock: { $gte: selectedQuantity },
                    variants: {
                        $elemMatch: {
                            caseDiameter: selectedDiameter,
                            stock: { $gte: selectedQuantity }
                        }
                    }
                },
                {
                    $inc: {
                        stock: -selectedQuantity,
                        "variants.$.stock": -selectedQuantity
                    }
                },
                { session }
            );

            if (stockResult.modifiedCount !== 1) {
                throw new Error(
                    "Stock changed while placing your order. Please try again."
                );
            }

            // Save order inside the transaction
            await order.save({ session });

            // Record coupon usage only after successful COD order creation
            if (appliedCoupon) {
                await recordCouponUsage(
                    appliedCoupon._id,
                    req.userId,
                    session
                );
            }
        });

        // 12. Remove purchased quantity from cart
        try {
            const cart = await Cart.findOne({
                user: req.userId
            });

            if (cart) {
                const cartItemIndex = cart.items.findIndex(item => {
                    const sameProduct =
                        String(item.product) === String(productId);

                    const itemDiameter = Number(
                        String(item.size || "")
                            .trim()
                            .replace(/\s*mm$/i, "")
                    );

                    return (
                        sameProduct &&
                        itemDiameter === selectedDiameter
                    );
                });

                if (cartItemIndex !== -1) {
                    const cartItem = cart.items[cartItemIndex];

                    if (cartItem.quantity <= selectedQuantity) {
                        cart.items.splice(cartItemIndex, 1);
                    } else {
                        cartItem.quantity -= selectedQuantity;
                    }

                    await cart.save();
                }
            }
        } catch (cartError) {
            console.error(
                "Buy Now cart cleanup error:",
                cartError
            );
        }

        // Send order confirmation email (runs in background, never blocks or breaks the order)
        sendOrderConfirmationEmail(order._id);

        // 13. Redirect to order confirmation
        return res.redirect(`/orders/${order._id}/success`);

    } catch (error) {
        console.error("Place Buy Now COD order error:", error);

        return res.status(400).send(
            error.message || "Unable to place your order. Please try again."
        );

    } finally {
        await session.endSession();
    }
};






// ========================================
// PLACE BUY NOW WALLET ORDER
// ========================================

export const placeBuyNowWalletOrder = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const {
            productId,
            size,
            quantity,
            selectedAddress,
            couponCode
        } = req.body;

        const normalizedCouponCode = getSingleCouponCode(couponCode);

        if (!mongoose.Types.ObjectId.isValid(productId)) {
            return res.status(400).send("Invalid product.");
        }

        const selectedQuantity = Number(quantity);

        if (
            !Number.isSafeInteger(selectedQuantity) ||
            selectedQuantity < 1
        ) {
            return res.status(400).send("Invalid quantity.");
        }

        const selectedDiameter = Number(
            String(size || "").trim().replace(/\s*mm$/i, "")
        );

        if (
            !Number.isFinite(selectedDiameter) ||
            selectedDiameter < 1 ||
            selectedDiameter > 100
        ) {
            return res.status(400).send("Invalid case diameter.");
        }

        const user = await User.findById(req.userId);

        if (!user) {
            return res.status(404).send("User not found.");
        }

        const address = user.address.id(selectedAddress);

        if (!address) {
            return res.status(400).send(
                "Please select a valid delivery address."
            );
        }

        const product = await Product.findOne({
            _id: productId,
            isDeleted: false
        });

        if (!product) {
            return res.status(404).send("Product is unavailable.");
        }

        const variant = (product.variants || []).find(
            item => Number(item.caseDiameter) === selectedDiameter
        );

        if (!variant) {
            return res.status(400).send(
                "Selected case diameter is unavailable."
            );
        }

        if (
            Number(product.stock) < selectedQuantity ||
            Number(variant.stock) < selectedQuantity
        ) {
            return res.status(400).send(
                stockMessage({
                    productName: product.productName,
                    diameter: selectedDiameter,
                    available: availableUnits(product, variant)
                })
            );
        }

        // Latest offer price (larger of product / category offer)
        const buyNowItem = await applyOfferToSingleItem(product, selectedQuantity);

        let appliedCoupon = null;
        let couponDiscount = 0;

        if (normalizedCouponCode) {
            const basePricing = calculateOrderPricing(
                [buyNowItem],
                0
            );

            const couponResult = await validateAndCalculateCoupon(
                normalizedCouponCode,
                req.userId,
                basePricing.subtotal
            );

            appliedCoupon = couponResult.coupon;
            couponDiscount = couponResult.couponDiscount;
        }

        const pricing = calculateOrderPricing(
            [buyNowItem],
            couponDiscount
        );

        const orderId = await generateOrderId();

        const order = new Order({
            orderId,
            user: req.userId,

            items: [{
                product: product._id,
                productName: product.productName,
                image: product.image?.[0] || "",
                ...buildOrderItemPriceFields(buyNowItem.offerPricing),
                quantity: selectedQuantity,
                size: String(selectedDiameter)
            }],

            deliveryAddress: {
                fullName: address.fullName,
                street: address.street,
                city: address.city,
                state: address.state,
                pincode: address.pincode,
                phone: address.phone
            },

            originalTotal: pricing.originalTotal,
            subtotal: pricing.subtotal,
            discount: pricing.discount,
            taxAmount: pricing.taxAmount,
            shippingCharge: pricing.shippingCharge,
            totalAmount: pricing.totalAmount,
            amountPaid: pricing.totalAmount,

            coupon: appliedCoupon ? appliedCoupon._id : null,
            couponCode: appliedCoupon ? appliedCoupon.code : "",
            couponDiscount,

            checkoutType: "BUY_NOW",
            paymentMethod: "WALLET",
            paymentStatus: "PAID",
            orderStatus: "PLACED"
        });

        await session.withTransaction(async () => {

            // Deduct wallet balance and record the debit transaction.
            await debitWallet({
                userId: req.userId,
                amount: pricing.totalAmount,
                description: `Payment for Buy Now order ${order.orderId}`,
                orderId: order._id,
                reference: `BUY_NOW:${order._id}`,
                session
            });

            // Deduct product and selected variant stock.
            const stockResult = await Product.updateOne(
                {
                    _id: product._id,
                    isDeleted: false,
                    stock: { $gte: selectedQuantity },
                    variants: {
                        $elemMatch: {
                            caseDiameter: selectedDiameter,
                            stock: { $gte: selectedQuantity }
                        }
                    }
                },
                {
                    $inc: {
                        stock: -selectedQuantity,
                        "variants.$.stock": -selectedQuantity
                    }
                },
                { session }
            );

            if (stockResult.modifiedCount !== 1) {
                throw new Error(
                    "Stock changed while placing your order. Please try again."
                );
            }

            await order.save({ session });

            if (appliedCoupon) {
                await recordCouponUsage(
                    appliedCoupon._id,
                    req.userId,
                    session
                );
            }
        });

        // Remove the purchased quantity from the matching cart item.
        try {
            const cart = await Cart.findOne({
                user: req.userId
            });

            if (cart) {
                const cartItemIndex = cart.items.findIndex(item => {
                    const itemDiameter = Number(
                        String(item.size || "")
                            .trim()
                            .replace(/\s*mm$/i, "")
                    );

                    return (
                        String(item.product) === String(productId) &&
                        itemDiameter === selectedDiameter
                    );
                });

                if (cartItemIndex !== -1) {
                    const cartItem = cart.items[cartItemIndex];

                    if (cartItem.quantity <= selectedQuantity) {
                        cart.items.splice(cartItemIndex, 1);
                    } else {
                        cartItem.quantity -= selectedQuantity;
                    }

                    await cart.save();
                }
            }
        } catch (cartError) {
            console.error("Buy Now wallet cart cleanup error:", cartError);
        }

        // Send order confirmation email (runs in background, never blocks or breaks the order)
        sendOrderConfirmationEmail(order._id);

        return res.redirect(`/orders/${order._id}/success`);

    } catch (error) {
        console.error("Place Buy Now Wallet order error:", error);

        return res.status(400).send(
            error.message || "Unable to place wallet order. Please try again."
        );

    } finally {
        await session.endSession();
    }
};








// ========================================
// BUY NOW: CREATE RAZORPAY PAYMENT ORDER
// ========================================

export const createBuyNowRazorpayOrder = async (req, res) => {

    
    try {
        const {
            productId,
            size,
            quantity,
            selectedAddress,
            couponCode
        } = req.body;

        const normalizedCouponCode = getSingleCouponCode(couponCode);

        // 1. Validate product ID
        if (!mongoose.Types.ObjectId.isValid(productId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product."
            });
        }

        // 2. Validate quantity
        const selectedQuantity = Number(quantity);

        if (
            !Number.isSafeInteger(selectedQuantity) ||
            selectedQuantity < 1
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid quantity."
            });
        }

        // 3. Validate case diameter
        const selectedDiameter = Number(
            String(size || "").trim().replace(/\s*mm$/i, "")
        );

        if (
            !Number.isFinite(selectedDiameter) ||
            selectedDiameter < 1 ||
            selectedDiameter > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid case diameter."
            });
        }

        // 4. Fetch logged-in user
        const user = await User.findById(req.userId);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found."
            });
        }

        // 5. Validate delivery address
        const address = user.address.id(selectedAddress);

        if (!address) {
            return res.status(400).json({
                success: false,
                message: "Please select a valid delivery address."
            });
        }

        // 6. Fetch latest product details
        const product = await Product.findOne({
            _id: productId,
            isDeleted: false
        });

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product is unavailable."
            });
        }

        // 7. Validate selected variant
        const variant = (product.variants || []).find(
            item => Number(item.caseDiameter) === selectedDiameter
        );

        if (!variant) {
            return res.status(400).json({
                success: false,
                message: "Selected case diameter is unavailable."
            });
        }

        // 8. Check current stock
        if (
            Number(product.stock) < selectedQuantity ||
            Number(variant.stock) < selectedQuantity
        ) {
            return res.status(400).json({
                success: false,
                message: stockMessage({
                    productName: product.productName,
                    diameter: selectedDiameter,
                    available: availableUnits(product, variant)
                }) + " Please update your quantity."
            });
        }


        // Latest offer price (larger of product / category offer)
        const buyNowItem = await applyOfferToSingleItem(product, selectedQuantity);

        // Validate the coupon again using the latest database details
        let appliedCoupon = null;
        let couponDiscount = 0;

        if (normalizedCouponCode) {
            const basePricing = calculateOrderPricing(
                [buyNowItem],
                0
            );

            const couponResult = await validateAndCalculateCoupon(
                normalizedCouponCode,
                req.userId,
                basePricing.subtotal
            );

            appliedCoupon = couponResult.coupon;
            couponDiscount = couponResult.couponDiscount;
        }

        // 9. Calculate pricing using database product details
        const pricing = calculateOrderPricing(
            [buyNowItem],
            couponDiscount
        );

        // 10. Generate application order ID
        const orderId = await generateOrderId();

        // Split payment: the wallet pays part, Razorpay pays the rest.
        // The wallet is debited only after Razorpay payment is verified.
        let walletAmountUsed = 0;
        let razorpayAmount = pricing.totalAmount;

        if (req.body.useWallet === true || req.body.useWallet === "true") {
            const wallet = await getWalletByUser(req.userId);
            const split = calculateWalletSplit(
                pricing.totalAmount,
                wallet?.balance
            );

            if (split.coversFully) {
                return res.status(400).json({
                    success: false,
                    message: "Your wallet balance covers this order. Please choose ZEITELLE Wallet payment."
                });
            }

            if (split.walletAmount <= 0) {
                return res.status(400).json({
                    success: false,
                    message: "Your wallet has no balance. Please choose Pay Online."
                });
            }

            walletAmountUsed = split.walletAmount;
            razorpayAmount = split.onlineAmount;
        }

        // 11. Create Razorpay order for the online part only
        const razorpayOrder = await createRazorpayOrder(
            razorpayAmount,
            orderId
        );

        // 12. Save a pending application order
        // Stock is NOT deducted at this stage.
        const order = new Order({
            orderId,
            user: req.userId,

            items: [
                {
                    product: product._id,
                    productName: product.productName,
                    image: product.image?.[0] || "",
                    ...buildOrderItemPriceFields(buyNowItem.offerPricing),
                    quantity: selectedQuantity,
                    size: String(selectedDiameter)
                }
            ],

            deliveryAddress: {
                fullName: address.fullName,
                street: address.street,
                city: address.city,
                state: address.state,
                pincode: address.pincode,
                phone: address.phone
            },

            originalTotal: pricing.originalTotal,
            subtotal: pricing.subtotal,
            discount: pricing.discount,
            taxAmount: pricing.taxAmount,
            shippingCharge: pricing.shippingCharge,
            totalAmount: pricing.totalAmount,



            coupon: appliedCoupon ? appliedCoupon._id : null,

            couponCode: appliedCoupon ? appliedCoupon.code : "",

            couponDiscount: couponDiscount,

            checkoutType: "BUY_NOW",

            paymentMethod: "RAZORPAY",
            paymentStatus: "PENDING",
            orderStatus: "PENDING",

            walletAmountUsed,
            razorpayAmount,

            razorpayOrderId: razorpayOrder.id
        });

        await order.save();

        // 13. Send Razorpay details to frontend
        return res.status(200).json({
            success: true,
            message: "Razorpay order created successfully.",

            key: process.env.RAZORPAY_KEY_ID,

            razorpayOrderId: razorpayOrder.id,

            amount: razorpayOrder.amount,

            currency: razorpayOrder.currency,

            orderId: order.orderId,

            applicationOrderId: order._id,

            walletAmountUsed,

            customer: {
                name: user.firstName + " " + user.lastName,
                email: user.email,
                contact: address.phone
            }
        });

    } catch (error) {
        console.error("Create Razorpay order error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to create payment order. Please try again."
        });
    }
};





// ========================================
// BUY NOW: RETRY RAZORPAY PAYMENT
// ========================================

export const retryBuyNowRazorpayPayment = async (req, res) => {
    try {
        const { orderId } = req.params;

        // 1. Validate application order ID
        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid order."
            });
        }

        // 2. Find the existing order belonging to this user
        const order = await Order.findOne({
            _id: orderId,
            user: req.userId,
            paymentMethod: "RAZORPAY"
        });

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Payment order not found."
            });
        }

        // 3. Prevent another payment if already paid
        if (order.paymentStatus === "PAID") {
            return res.status(400).json({
                success: false,
                message: "This order has already been paid.",
                redirectUrl: `/orders/${order._id}/success`
            });
        }

        // 4. Only pending orders can be retried
        if (
            order.paymentStatus !== "PENDING" ||
            order.orderStatus !== "PENDING"
        ) {
            return res.status(400).json({
                success: false,
                message: "This order is not eligible for payment retry."
            });
        }

        // 5. Check the previous Razorpay order
        if (order.razorpayOrderId) {
            const previousRazorpayOrder =
                await razorpay.orders.fetch(order.razorpayOrderId);

            if (previousRazorpayOrder.status === "paid") {
                return res.status(400).json({
                    success: false,
                    message: "The previous payment may already be completed. Please contact support before retrying."
                });
            }
        }

        // 6. Check current product availability and stock
        for (const item of order.items) {
            const product = await Product.findOne({
                _id: item.product,
                isDeleted: false
            });

            if (!product) {
                return res.status(400).json({
                    success: false,
                    message: `${item.productName} is no longer available.`
                });
            }

            const selectedDiameter = Number(
                String(item.size || "")
                    .trim()
                    .replace(/\s*mm$/i, "")
            );

            const variant = (product.variants || []).find(
                variant =>
                    Number(variant.caseDiameter) === selectedDiameter
            );

            if (
                !variant ||
                Number(product.stock) < item.quantity ||
                Number(variant.stock) < item.quantity
            ) {
                return res.status(400).json({
                    success: false,
                    message: stockMessage({
                        productName: item.productName,
                        diameter: selectedDiameter,
                        available: variant ? availableUnits(product, variant) : 0
                    })
                });
            }
        }

        // 7. Split payment: re-check the wallet balance before retrying
        if (Number(order.walletAmountUsed) > 0) {
            const wallet = await getWalletByUser(req.userId);
            const split = calculateWalletSplit(
                order.totalAmount,
                wallet?.balance
            );

            if (split.coversFully) {
                return res.status(400).json({
                    success: false,
                    message: "Your wallet balance now covers this order. Please place a new order with ZEITELLE Wallet."
                });
            }

            order.walletAmountUsed = split.walletAmount;
            order.razorpayAmount = split.walletAmount > 0
                ? split.onlineAmount
                : order.totalAmount;
        }

        // Create a new Razorpay order for the online part
        const newRazorpayOrder = await createRazorpayOrder(
            getOnlineAmount(order),
            order.orderId
        );

        // 8. Update the existing application order
        order.razorpayOrderId = newRazorpayOrder.id;
        await order.save();

        // 9. Fetch customer details
        const user = await User.findById(req.userId);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found."
            });
        }

        // 10. Send new payment details to frontend
        return res.status(200).json({
            success: true,
            message: "Payment retry order created successfully.",
            key: process.env.RAZORPAY_KEY_ID,
            razorpayOrderId: newRazorpayOrder.id,
            amount: newRazorpayOrder.amount,
            currency: newRazorpayOrder.currency,
            orderId: order.orderId,
            applicationOrderId: order._id,

            customer: {
                name: `${user.firstName} ${user.lastName}`,
                email: user.email,
                contact: order.deliveryAddress.phone
            }
        });

    } catch (error) {
        console.error("Retry Razorpay payment error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to retry payment. Please try again."
        });
    }
};




 // ========================================
// BUY NOW: VERIFY RAZORPAY PAYMENT
// ========================================

export const verifyBuyNowRazorpayPayment = async (req, res) => {
    const session = await mongoose.startSession();

    let verifiedPayment = null;
    let applicationOrderRef = null;

    try {
        const {
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature,
            applicationOrderId
        } = req.body;

        // 1. Validate required payment details
        if (
            !razorpay_order_id ||
            !razorpay_payment_id ||
            !razorpay_signature ||
            !mongoose.Types.ObjectId.isValid(applicationOrderId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment details."
            });
        }

        // 2. Find the pending application order belonging to this user
        const order = await Order.findOne({
            _id: applicationOrderId,
            user: req.userId,
            razorpayOrderId: razorpay_order_id,
            paymentMethod: "RAZORPAY"
        });

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Payment order not found."
            });
        }

        // 3. Verify Razorpay signature
        const generatedSignature = crypto
            .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest("hex");

        const receivedBuffer = Buffer.from(razorpay_signature, "hex");
        const generatedBuffer = Buffer.from(generatedSignature, "hex");

        if (
            receivedBuffer.length !== generatedBuffer.length ||
            !crypto.timingSafeEqual(receivedBuffer, generatedBuffer)
        ) {
            return res.status(400).json({
                success: false,
                message: "Payment signature verification failed."
            });
        }

        // 4. Fetch payment directly from Razorpay
        const payment = await razorpay.payments.fetch(
            razorpay_payment_id
        );

        if (
            payment.order_id !== razorpay_order_id ||
            payment.status !== "captured" ||
            Number(payment.amount) !== Math.round(getOnlineAmount(order) * 100) ||
            payment.currency !== "INR"
        ) {
            return res.status(400).json({
                success: false,
                message: "Payment has not been successfully captured."
            });
        }

        verifiedPayment = payment;
        applicationOrderRef = order;

        // 5. Start transaction and prevent duplicate processing
        let alreadyPaid = false;

        await session.withTransaction(async () => {
            const currentOrder = await Order.findOne({
                _id: applicationOrderId,
                user: req.userId,
                razorpayOrderId: razorpay_order_id
            }).session(session);

            if (!currentOrder) {
                throw new Error("Order not found.");
            }

            // Idempotency: do not deduct stock twice
            if (currentOrder.paymentStatus === "PAID") {
                if (
                    currentOrder.razorpayPaymentId !== razorpay_payment_id
                ) {
                    throw new Error("This order has already been paid.");
                }

                alreadyPaid = true;
                return;
            }

            if (
                currentOrder.paymentStatus !== "PENDING" ||
                currentOrder.orderStatus !== "PENDING"
            ) {
                throw new Error("This order is no longer awaiting payment.");
            }

            // Split payment: take the wallet part now. If the balance is no
            // longer enough, the whole transaction fails and the Razorpay
            // part is refunded below.
            if (Number(currentOrder.walletAmountUsed) > 0) {
                await debitWallet({
                    userId: currentOrder.user,
                    amount: currentOrder.walletAmountUsed,
                    description: `Wallet part of payment for order ${currentOrder.orderId}`,
                    orderId: currentOrder._id,
                    reference: `ORDER:${currentOrder.orderId}:WALLET_PART`,
                    session
                });
            }

            // 6. Deduct stock only after verified payment
            for (const item of currentOrder.items) {
                const selectedDiameter = Number(
                    String(item.size || "")
                        .trim()
                        .replace(/\s*mm$/i, "")
                );

                if (!Number.isFinite(selectedDiameter)) {
                    throw new Error("Invalid product variant.");
                }

                const stockResult = await Product.updateOne(
                    {
                        _id: item.product,
                        isDeleted: false,
                        stock: { $gte: item.quantity },
                        variants: {
                            $elemMatch: {
                                caseDiameter: selectedDiameter,
                                stock: { $gte: item.quantity }
                            }
                        }
                    },
                    {
                        $inc: {
                            stock: -item.quantity,
                            "variants.$.stock": -item.quantity
                        }
                    },
                    { session }
                );

                if (stockResult.modifiedCount !== 1) {
                    throw new Error(
                        stockMessage({
                            productName: item.productName,
                            diameter: selectedDiameter
                        })
                    );
                }
            }

            // 7. Mark the order as paid
            currentOrder.paymentStatus = "PAID";
            currentOrder.razorpayPaymentId = razorpay_payment_id;
            currentOrder.orderStatus = "PLACED";

            // Preserve the original amount actually paid.
            // This must not change when individual products are cancelled.
            currentOrder.amountPaid = currentOrder.totalAmount;

            await currentOrder.save({ session });


            // Record coupon usage after successful Razorpay payment.
            if (currentOrder.coupon) {
                await recordCouponUsage(
                    currentOrder.coupon,
                    currentOrder.user,
                    session
                );
            }
        });

        // 8. Remove the purchased quantity from the Buy Now cart
        if (!alreadyPaid) {
            try {
                const cart = await Cart.findOne({
                    user: req.userId
                });

                if (cart) {
                    for (const purchasedItem of order.items) {
                        const diameter = Number(
                            String(purchasedItem.size || "")
                                .trim()
                                .replace(/\s*mm$/i, "")
                        );

                        const cartItemIndex = cart.items.findIndex(item => {
                            const cartDiameter = Number(
                                String(item.size || "")
                                    .trim()
                                    .replace(/\s*mm$/i, "")
                            );

                            return (
                                String(item.product) === String(purchasedItem.product) &&
                                cartDiameter === diameter
                            );
                        });

                        if (cartItemIndex !== -1) {
                            const cartItem = cart.items[cartItemIndex];

                            if (cartItem.quantity <= purchasedItem.quantity) {
                                cart.items.splice(cartItemIndex, 1);
                            } else {
                                cartItem.quantity -= purchasedItem.quantity;
                            }
                        }
                    }

                    await cart.save();
                }
            } catch (cartError) {
                console.error("Razorpay cart cleanup error:", cartError);
            }
        }

        // Send order confirmation email only for the first successful verification
        // (alreadyPaid means the email was already sent earlier)
        if (!alreadyPaid) {
            sendOrderConfirmationEmail(applicationOrderId);
        }

        return res.status(200).json({
            success: true,
            message: "Payment verified successfully.",
            redirectUrl: `/orders/${applicationOrderId}/success`
        });

    } catch (error) {
        console.error("Razorpay payment verification error:", error);

        // Razorpay captured the money but the order could not be completed
        if (verifiedPayment && applicationOrderRef) {
            const result = await refundFailedCapture(
                applicationOrderRef._id,
                verifiedPayment.id
            );

            if (result.completed) {
                return res.status(200).json({
                    success: true,
                    message: "Payment verified successfully.",
                    redirectUrl: `/orders/${applicationOrderRef._id}/success`
                });
            }

            return res.status(400).json({
                success: false,
                message: result.message
            });
        }

        return res.status(400).json({
            success: false,
            message: error.message || "Unable to verify payment."
        });

    } finally {
        await session.endSession();
    }
};







// ========================================
// USER: ORDER SUCCESS PAGE
// ========================================

export const getOrderSuccessPage = async (req, res) => {
    try {
        const { orderId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return renderOrderNotFound(res);
        }

        const order = await Order.findOne({
            _id: orderId,
            user: req.userId
        }).lean();

        if (!order) {
            return renderOrderNotFound(res);
        }

        // Show the success page for paid Razorpay/Wallet orders or placed COD orders.
        const isPaidOnline =
            ["RAZORPAY", "WALLET"].includes(order.paymentMethod) &&
            order.paymentStatus === "PAID";

        const isPlacedCod =
            order.paymentMethod === "COD" &&
            order.orderStatus !== "PENDING";

        if (!isPaidOnline && !isPlacedCod) {
            return res.redirect(`/orders/${order._id}`);
}

        return res.render("user/orderSuccess", { order });

    } catch (error) {
        console.error("Order success page error:", error);
        return res.status(500).send("Unable to load order confirmation.");
    }
};




// ========================================
// USER: PAYMENT FAILED PAGE
// ========================================


// ========================================
// USER: PAYMENT FAILED PAGE
// ========================================

export const getPaymentFailurePage = async (req, res) => {
    try {
        const { orderId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return renderOrderNotFound(res);
        }

        const order = await Order.findOne({
            _id: orderId,
            user: req.userId
        }).lean();

        if (!order) {
            return renderOrderNotFound(res);
        }

        // Only unpaid Razorpay orders can show this page
        if (
            order.paymentMethod !== "RAZORPAY" ||
            order.paymentStatus === "PAID"
        ) {
            return res.redirect(`/orders/${order._id}`);
        }

        const reason = String(req.query.reason || "")
            .trim()
            .slice(0, 200);

        return res.render("user/paymentFailed", {
            order,
            reason
        });

    } catch (error) {
        console.error("Payment failed page error:", error);

        return res.status(500).send(
            "Unable to load this page."
        );
    }
};




// ========================================
// USER: MY ORDERS + SEARCH ORDER / PRODUCT
// ========================================

// Number of orders shown on each page of "My Orders"
const MY_ORDERS_PER_PAGE = 5;

export const getMyOrders = async (req, res) => {
    try {
        const search = String(req.query.search || "")
            .trim()
            .slice(0, 50);

        // Always restrict results to the logged-in user, and hide orders
        // whose online payment was never completed
        const baseFilter = {
            user: req.userId,
            ...confirmedOrdersFilter
        };

        const filter = { ...baseFilter };

        if (search) {
            const escapedSearch = search.replace(
                /[.*+?^${}()|[\]\\]/g,
                "\\$&"
            );

            filter.$or = [
                {
                    orderId: {
                        $regex: escapedSearch,
                        $options: "i"
                    }
                },
                {
                    "items.productName": {
                        $regex: escapedSearch,
                        $options: "i"
                    }
                }
            ];
        }

        // totalOrders    = all of the user's orders (used for the empty state)
        // filteredCount  = orders matching the current search (used for paging)
        const [totalOrders, filteredCount] = await Promise.all([
            Order.countDocuments(baseFilter),
            Order.countDocuments(filter)
        ]);

        const totalPages = Math.max(
            1,
            Math.ceil(filteredCount / MY_ORDERS_PER_PAGE)
        );

        // Clamp the requested page so ?page=999 or ?page=abc never breaks
        const currentPage = Math.min(
            totalPages,
            Math.max(1, parseInt(req.query.page, 10) || 1)
        );

        // Count all products purchased (ignores cancelled orders and cancelled items)
        const allOrders = await Order.find({
            ...baseFilter,
            orderStatus: { $ne: "CANCELLED" }
        });

        let purchasedCount = 0;

        allOrders.forEach(order => {
            order.items.forEach(item => {
                if (item.status === "ACTIVE") {
                    purchasedCount += item.quantity;
                }
            });
        });

        const orders = await Order.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip((currentPage - 1) * MY_ORDERS_PER_PAGE)
            .limit(MY_ORDERS_PER_PAGE)
            .lean();

        return res.render("user/myOrders", {
            orders,
            search,
            totalOrders,
            filteredCount,
            purchasedCount,
            currentPage,
            totalPages,
            ordersPerPage: MY_ORDERS_PER_PAGE
        });

    } catch (error) {
        console.error("Get my orders error:", error);

        return res.status(500).send(
            "Unable to load your orders. Please try again."
        );
    }
};









// ========================================
// USER: ORDER DETAILS
// ========================================

export const getOrderDetails = async (req, res) => {
    try {
        const { orderId } = req.params;

        // Validate MongoDB order ID
        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return renderOrderNotFound(res);
        }

        // Find the order AND verify ownership
        let orderDoc = await Order.findOne({
            _id: orderId,
            user: req.userId
        });

        if (!orderDoc) {
            return renderOrderNotFound(res);
        }

        // Pick up Razorpay refunds that finished since the last visit
        if (orderDoc.refundStatus === "PENDING") {
            await syncPendingRefunds(orderDoc);
        }

        const order = orderDoc.toObject();

        const notice = ["order-cancelled", "item-cancelled"].includes(req.query.notice)
            ? req.query.notice
            : "";

        const noticeItem =
            req.query.item !== undefined && Number.isInteger(Number(req.query.item))
                ? Number(req.query.item)
                : null;

        // Refund details for the cancellation message
        let noticeRefund = null;

        if (notice === "item-cancelled" && noticeItem !== null && order.items[noticeItem]) {
            const cancelled = order.items[noticeItem];

            noticeRefund = {
                amount: Number(cancelled.refundAmount) || 0,
                status: cancelled.refundStatus || "NOT_INITIATED",
                destination: cancelled.refundDestination || "ORIGINAL"
            };
        }

        if (notice === "order-cancelled") {
            // Products cancelled by the latest "cancel entire order" request
            const stamp = order.refundInitiatedAt
                ? new Date(order.refundInitiatedAt).getTime()
                : null;

            const justCancelled = order.items.filter(item =>
                stamp !== null &&
                item.refundInitiatedAt &&
                new Date(item.refundInitiatedAt).getTime() === stamp
            );

            noticeRefund = {
                amount: round2(
                    justCancelled.reduce((sum, item) => sum + (Number(item.refundAmount) || 0), 0)
                ),
                status: deriveRefundStatus(justCancelled),
                destination: justCancelled[0]?.refundDestination || "ORIGINAL"
            };
        }

        return res.render("user/orderDetails", {
            order,
            notice,
            noticeItem,
            noticeRefund
        });
        
    } catch (error) {
        console.error("Get order details error:", error);

        return res.status(500).send(
            "Unable to load order details. Please try again."
        );
    }
};









// ========================================
// HELPER: RESTORE PRODUCT AND VARIANT STOCK
// ========================================

const restoreProductStock = async (item, session) => {
    const selectedDiameter = Number(
        String(item.size || "").trim().replace(/\s*mm$/i, "")
    );

    if (!Number.isFinite(selectedDiameter)) {
        throw new Error("Invalid product case diameter.");
    }

    const result = await Product.updateOne(
        {
            _id: item.product,
            variants: {
                $elemMatch: {
                    caseDiameter: selectedDiameter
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

    if (result.modifiedCount !== 1) {
        throw new Error(
            `Unable to restore stock for ${item.productName}.`
        );
    }
};




// ========================================
// HELPERS: CANCELLATION OF PREPAID ORDERS
// ========================================

const round2 = (value) => Math.round(Number(value) * 100) / 100;

// Online order whose payment was never completed (stock was not deducted,
// no money was confirmed, so there is nothing to refund or restore).
const isUnpaidOnlineOrder = (order) =>
    order.paymentMethod === "RAZORPAY" &&
    order.orderStatus === "PENDING" &&
    ["PENDING", "FAILED"].includes(order.paymentStatus);

// Order stage in which cancelling is allowed
const orderStatusAllowsCancellation = (order) =>
    ["PLACED", "CONFIRMED", "PROCESSING"].includes(order.orderStatus) ||
    isUnpaidOnlineOrder(order);

// COD orders must be unpaid. Online orders must be paid (so they can be
const paymentAllowsCancellation = (order) => {
    if (order.paymentMethod === "RAZORPAY") {
        return order.paymentStatus === "PAID" || isUnpaidOnlineOrder(order);
    }

    if (order.paymentMethod === "WALLET") {
        return order.paymentStatus === "PAID";
    }

    // COD orders must not already be paid
    return order.paymentStatus !== "PAID";
};

const isPaidOnlineOrder = (order) =>
    ["RAZORPAY", "WALLET"].includes(order.paymentMethod) &&
    order.paymentStatus === "PAID";


// Share of the coupon discount that belongs to one product (kept proportional
const getItemCouponShare = (order, itemTotal) => {
    const subtotalBefore = Number(order.subtotal) || itemTotal;
    const couponBefore = Number(order.couponDiscount) || 0;

    return couponBefore > 0 && subtotalBefore > 0
        ? round2(couponBefore * itemTotal / subtotalBefore)
        : 0;
};

// Splits one refund total across the products being cancelled, so each product
// records its own refundAmount. The last product absorbs rounding and any
// shipping charge, so the parts always add up to the total.
const allocateRefundAcrossItems = (order, indexes, totalRefund) => {
    const allocation = {};
    let allocated = 0;

    indexes.forEach((position, loopIndex) => {
        const item = order.items[position];
        const itemTotal = Number(item.price) * Number(item.quantity);

        let share = loopIndex === indexes.length - 1
            ? round2(totalRefund - allocated)
            : round2(itemTotal - getItemCouponShare(order, itemTotal));

        share = Math.max(0, share);
        allocation[position] = share;
        allocated = round2(allocated + share);
    });

    return allocation;
};

// Worst refund state across all refunded products: FAILED > PENDING > PROCESSED
const deriveRefundStatus = (items) => {
    const states = items
        .map(item => item.refundStatus)
        .filter(status => status && status !== "NOT_INITIATED");

    if (states.length === 0) return "NOT_INITIATED";
    if (states.includes("FAILED")) return "FAILED";
    if (states.includes("PENDING")) return "PENDING";
    return "PROCESSED";
};

// Keeps the order-level refund/payment status in step with its products
const refreshOrderRefundStatus = async (orderId) => {
    const order = await Order.findById(orderId);
    if (!order) return;

    const status = deriveRefundStatus(order.items);
    if (status === "NOT_INITIATED") return;

    order.refundStatus = status;

    const allCancelled = order.items.every(item => item.status === "CANCELLED");

    if (allCancelled) {
        order.paymentStatus = status === "PROCESSED" ? "REFUNDED" : "REFUND_PENDING";
        if (status === "PROCESSED" && !order.refundProcessedAt) {
            order.refundProcessedAt = new Date();
        }
    }

    await order.save();
};

// There is no Razorpay webhook in this project, so refunds that are still
// "PENDING" are checked against Razorpay when the customer opens the order.
const syncPendingRefunds = async (order) => {
    const pendingIds = [
        ...new Set(
            order.items
                .filter(item => item.refundStatus === "PENDING" && item.razorpayRefundId)
                .map(item => item.razorpayRefundId)
        )
    ];

    if (pendingIds.length === 0) return false;

    let changed = false;

    for (const refundId of pendingIds) {
        try {
            const refund = await fetchRazorpayRefund(refundId);
            const processed = refund.status === "processed";
            const failed = refund.status === "failed";

            if (!processed && !failed) continue;

            const now = new Date();
            const newStatus = processed ? "PROCESSED" : "FAILED";

            order.items.forEach(item => {
                if (item.razorpayRefundId === refundId && item.refundStatus === "PENDING") {
                    item.refundStatus = newStatus;
                    item.refundProcessedAt = processed ? now : null;
                }
            });

            order.refundTransactions.forEach(txn => {
                if (txn.razorpayRefundId === refundId && txn.status === "PENDING") {
                    txn.status = newStatus;
                    txn.processedAt = processed ? now : null;
                }
            });

            changed = true;
        } catch (error) {
            console.error("Refund status sync error:", error?.error || error.message);
        }
    }

    if (changed) {
        order.refundStatus = deriveRefundStatus(order.items);

        if (order.items.every(item => item.status === "CANCELLED")) {
            order.paymentStatus =
                order.refundStatus === "PROCESSED" ? "REFUNDED" : "REFUND_PENDING";
        }

        await order.save();
    }

    return changed;
};

// Sends the refund to Razorpay AFTER the cancellation has been saved.
// A refund failure never undoes the cancellation; it is flagged for follow-up.
const runCancellationRefund = async (job) => {
    if (!job) return;

    const {
        orderId,
        paymentId,
        amount,
        reason,
        receipt,
        itemIndexes,
        fullOrder
    } = job;

    try {
        if (!paymentId) {
            throw new Error("Missing Razorpay payment ID.");
        }

        const refund = await refundRazorpayPayment(
            paymentId,
            amount,
            receipt,
            reason
        );

        const processed = refund.status === "processed";
        const now = new Date();

        const set = {
            razorpayRefundId: refund.id,
            refundStatus: processed ? "PROCESSED" : "PENDING",
            refundProcessedAt: processed ? now : null
        };

        if (fullOrder) {
            set.paymentStatus = processed ? "REFUNDED" : "REFUND_PENDING";
        }

        for (const index of itemIndexes) {
            set[`items.${index}.refundStatus`] = processed ? "PROCESSED" : "PENDING";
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
                        status: processed ? "PROCESSED" : "PENDING",
                        itemIndexes,
                        initiatedAt: now,
                        processedAt: processed ? now : null
                    }
                }
            }
        );

        await refreshOrderRefundStatus(orderId);

    } catch (error) {
        console.error("Cancellation refund error:", error?.error || error);

        const set = {
            refundStatus: "FAILED",
            refundReason: `Automatic refund failed: ${error?.error?.description || error.message || "Unknown error"}`
        };

        for (const index of itemIndexes) {
            set[`items.${index}.refundStatus`] = "FAILED";
        }

        try {
            await Order.updateOne({ _id: orderId }, { $set: set });
            await refreshOrderRefundStatus(orderId);
        } catch (updateError) {
            console.error("Unable to record refund failure:", updateError);
        }
    }
};




// Shows the customer what will be refunded before they confirm
const getCancellationRefundPreview = (order, itemIndex) => {
    if (!isPaidOnlineOrder(order)) {
        return { isPrepaid: false, amount: 0 };
    }

    // Entire order: everything still held
    if (itemIndex === null || itemIndex === undefined) {
        return { isPrepaid: true, amount: round2(order.totalAmount) };
    }

    const item = order.items[itemIndex];

    const activeCount = order.items.filter(
        orderItem => orderItem.status !== "CANCELLED"
    ).length;

    // Last remaining product: everything still held
    if (activeCount <= 1) {
        return { isPrepaid: true, amount: round2(order.totalAmount) };
    }

    const itemTotal = Number(item.price) * Number(item.quantity);
    const couponShare = getItemCouponShare(order, itemTotal);

    return {
        isPrepaid: true,
        amount: Math.min(round2(itemTotal - couponShare), round2(order.totalAmount))
    };
};




// ========================================
// USER: CANCELLATION PAGE
// ========================================

export const getCancelOrderPage = async (req, res) => {
    try {
        const { orderId } = req.params;
        const { itemIndex } = req.query;

        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return renderOrderNotFound(res);
        }

        const order = await Order.findOne({
            _id: orderId,
            user: req.userId
        }).lean();

        if (!order) {
            return renderOrderNotFound(res);
        }

        if (
            !orderStatusAllowsCancellation(order) ||
            !paymentAllowsCancellation(order)
        ) {
            return res.status(400).send(
                "This order can no longer be cancelled."
            );
        }

        let item = null;
        let selectedIndex = null;

        if (itemIndex !== undefined) {
            selectedIndex = Number(itemIndex);

            if (
                !Number.isInteger(selectedIndex) ||
                selectedIndex < 0 ||
                selectedIndex >= order.items.length
            ) {
                return res.status(400).send("Invalid order item.");
            }

            item = order.items[selectedIndex];

            if (item.status === "CANCELLED") {
                return res.status(400).send(
                    "This product is already cancelled."
                );
            }

            if (isUnpaidOnlineOrder(order)) {
                return res.status(400).send(
                    "Payment for this order is not completed. Please cancel the entire order instead."
                );
            }

        } else {
            const activeItems = order.items.filter(
                item => item.status !== "CANCELLED"
            );

            if (activeItems.length === 0) {
                return res.status(400).send(
                    "This order is already cancelled."
                );
            }
        }

        return res.render("user/cancelOrder", {
            order,
            item,
            itemIndex: selectedIndex,
            cancellationReasons,
            refundInfo: getCancellationRefundPreview(order, selectedIndex)
        });


    } catch (error) {
        console.error("Cancellation page error:", error);

        return res.status(500).send(
            "Unable to load cancellation page."
        );
    }
};


// ========================================
// USER: CANCEL ENTIRE ORDER
// ========================================

export const cancelOrder = async (req, res) => {
    const session = await mongoose.startSession();
    let refundJob = null;

    try {
        const { orderId } = req.params;

        const reason = String(req.body.reason || "").trim();
        const description = String(req.body.description || "").trim();
        const otherReason = String(req.body.otherReason || "").trim();


        if (!cancellationReasons.includes(reason)) {
            return res.status(400).send(
                "Please select a valid cancellation reason."
            );
        }

        if (reason === "Other" && !otherReason) {
            return res.status(400).send(
                "Please specify your cancellation reason."
            );
        }

        if (description.length > 500 || otherReason.length > 500) {
            return res.status(400).send(
                "Cancellation details cannot exceed 500 characters."
            );
        }

        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return renderOrderNotFound(res);
        }

        await session.withTransaction(async () => {

            const order = await Order.findOne({
                _id: orderId,
                user: req.userId
            }).session(session);

            if (!order) {
                throw new Error("Order not found.");
            }

            if (
                !orderStatusAllowsCancellation(order)
            ) {
                throw new Error(
                    "This order can no longer be cancelled."
                );
            }

            if (!paymentAllowsCancellation(order)) {
                throw new Error(
                    "This order can no longer be cancelled."
                );
            }

            const activeItems = order.items.filter(
                item => item.status !== "CANCELLED"
            );

            if (activeItems.length === 0) {
                throw new Error("This order is already cancelled.");
            }

            // Remember which products are active BEFORE they are marked cancelled
            const activeIndexes = order.items
                .map((orderItem, position) =>
                    orderItem.status !== "CANCELLED" ? position : -1
                )
                .filter(position => position >= 0);


            // Stock is only deducted after payment, so an unpaid online
            // order has nothing to restore.
            const unpaidOnline = isUnpaidOnlineOrder(order);

            // Restore stock for every active item
            for (const item of activeItems) {
                if (!unpaidOnline) {
                    await restoreProductStock(item, session);
                }
                item.status = "CANCELLED";

                // Keep the customer's reason on every product as well
                item.cancellationReason = reason;
                item.cancellationDescription = description;
                item.otherCancellationReason = reason === "Other" ? otherReason : "";
            }


            order.orderStatus = "CANCELLED";

            // Save the user's cancellation details
            order.cancellationReason = reason;
            order.cancellationDescription = description;
            order.otherCancellationReason = reason === "Other" ? otherReason : "";

// Prepaid order: mark the refund as pending (sent to Razorpay after commit)
// Prepaid order: refund directly to the customer's wallet
if (isPaidOnlineOrder(order)) {
    const refundAmount = round2(order.totalAmount);

    if (!(refundAmount > 0)) {
        throw new Error("There is no paid amount to refund.");
    }

    const refundTime = new Date();

    // Preserve the original amount paid
    if (!order.amountPaid) {
        order.amountPaid = round2(
            Number(order.totalAmount) + Number(order.refundAmount || 0)
        );
    }

    // Mark every cancelled product as refunded to wallet
    for (const position of activeIndexes) {
        const item = order.items[position];

        item.refundStatus = "PROCESSED";
        item.refundAmount = refundAmount > 0
            ? round2(
                allocateRefundAcrossItems(
                    order,
                    activeIndexes,
                    refundAmount
                )[position]
            )
            : 0;

        item.refundDestination = "WALLET";
        item.refundInitiatedAt = refundTime;
        item.refundProcessedAt = refundTime;
    }

    // Update order refund details
    order.paymentStatus = "REFUNDED";
    order.refundStatus = "PROCESSED";
    order.refundDestination = "WALLET";

    order.refundAmount = round2(
        Number(order.refundAmount || 0) + refundAmount
    );

    order.refundReason = `Order cancelled by customer: ${reason}`;
    order.refundInitiatedAt = refundTime;
    order.refundProcessedAt = refundTime;

    // Credit the customer's wallet inside the same transaction
    await creditWallet({
        userId: order.user,
        amount: refundAmount,
        description: `Refund for cancelled order ${order.orderId}`,
        orderId: order._id,
        reference: `CANCEL:${order._id}:all`,
        session
    });

    // Record the refund transaction
    order.refundTransactions.push({
        amount: refundAmount,
        reason: order.refundReason,
        status: "PROCESSED",
        refundDestination: "WALLET",
        itemIndexes: activeIndexes,
        initiatedAt: refundTime,
        processedAt: refundTime
    });
}

            await order.save({ session });
        });

        // Refund is requested only after the cancellation is safely saved
        await runCancellationRefund(refundJob);

        return res.redirect(`/orders/${orderId}?notice=order-cancelled`);

    } catch (error) {
        console.error("Cancel order error:", error);


        return res.status(400).send(
            error.message || "Unable to cancel order."
        );

    } finally {
        await session.endSession();
    }
};


// ========================================
// USER: CANCEL INDIVIDUAL ORDER PRODUCT
// ========================================

export const cancelOrderItem = async (req, res) => {
    const session = await mongoose.startSession();
    let refundJob = null;

    try {
        const { orderId, itemIndex } = req.params;

        const reason = String(req.body.reason || "").trim();
        const description = String(req.body.description || "").trim();
        const otherReason = String(req.body.otherReason || "").trim();

        if (!cancellationReasons.includes(reason)) {
            return res.status(400).send(
                "Please select a valid cancellation reason."
            );
        }

        if (reason === "Other" && !otherReason) {
            return res.status(400).send(
                "Please specify your cancellation reason."
            );
        }

        if (description.length > 500 || otherReason.length > 500) {
            return res.status(400).send(
                "Cancellation details cannot exceed 500 characters."
            );
        }       


        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return renderOrderNotFound(res);
        }

        const index = Number(itemIndex);

        if (!Number.isInteger(index) || index < 0) {
            return res.status(400).send("Invalid order item.");
        }

        await session.withTransaction(async () => {

            const order = await Order.findOne({
                _id: orderId,
                user: req.userId
            }).session(session);

            if (!order) {
                throw new Error("Order not found.");
            }

            if (
                !orderStatusAllowsCancellation(order)
            ) {
                throw new Error(
                    "Products in this order can no longer be cancelled."
                );
            }

            if (!paymentAllowsCancellation(order)) {
                throw new Error(
                    "This order can no longer be cancelled."
                );
            }

            if (index >= order.items.length) {
                throw new Error("Order item not found.");
            }

            const item = order.items[index];

            if (item.status === "CANCELLED") {
                throw new Error("This product is already cancelled.");
            }

            if (isUnpaidOnlineOrder(order)) {
                throw new Error(
                    "Payment for this order is not completed. Please cancel the entire order instead."
                );
            }

            // Restore stock for this product only
            await restoreProductStock(item, session);


            // Mark only this item as cancelled
            item.status = "CANCELLED";


            // Save the user's cancellation details for this product
            item.cancellationReason = reason;
            item.cancellationDescription = description;
            item.otherCancellationReason = reason === "Other" ? otherReason : "";




            // Get products that are still active
            const remainingItems = order.items.filter(
                orderItem => orderItem.status !== "CANCELLED"
            );

            // Recalculate subtotal using only active products
            const newSubtotal = remainingItems.reduce(
                (total, orderItem) => {
                    return total + (
                        Number(orderItem.price) * Number(orderItem.quantity)
                    );
                },
                0
            );

            // Apply the existing pricing rules
            const newTaxAmount =
                newSubtotal > 0
                    ? Math.round(newSubtotal * 18 / 118)
                    : 0;

            const newShippingCharge =
                newSubtotal > 0 && newSubtotal < 10000
                    ? 100
                    : 0;


            const allCancelledNow = remainingItems.length === 0;

            if (isPaidOnlineOrder(order)) {

                // PREPAID: refund this product's share of what was actually paid
                const itemTotal = Number(item.price) * Number(item.quantity);
                const couponBefore = Number(order.couponDiscount) || 0;
                const couponShare = getItemCouponShare(order, itemTotal);

                // Make sure we always know what the customer originally paid
                if (!order.amountPaid) {
                    order.amountPaid = round2(
                        Number(order.totalAmount) + Number(order.refundAmount || 0)
                    );
                }

                // Cancelling the last product refunds everything still held
                let refundAmount = allCancelledNow
                    ? round2(order.totalAmount)
                    : round2(itemTotal - couponShare);

                refundAmount = Math.min(refundAmount, round2(order.totalAmount));

                if (!(refundAmount > 0)) {
                    throw new Error("There is no paid amount to refund for this product.");
                }

                // Shipping already paid is not recalculated for prepaid orders
                order.subtotal = newSubtotal;
                order.taxAmount = newTaxAmount;
                order.couponDiscount = Math.max(0, round2(couponBefore - couponShare));
                order.totalAmount = round2(Number(order.totalAmount) - refundAmount);

                // Refund this product directly to the customer's wallet
                const refundTime = new Date();

                item.refundStatus = "PROCESSED";
                item.refundAmount = refundAmount;
                item.refundDestination = "WALLET";
                item.refundInitiatedAt = refundTime;
                item.refundProcessedAt = refundTime;

                order.refundAmount = round2(
                    Number(order.refundAmount || 0) + refundAmount
                );

                order.refundReason = `Product cancelled by customer: ${reason}`;
                order.refundInitiatedAt = refundTime;
                order.refundDestination = "WALLET";

                // Update the overall refund status
                order.refundStatus = deriveRefundStatus(order.items);

                if (allCancelledNow) {
                    order.paymentStatus = "REFUNDED";
                    order.refundStatus = "PROCESSED";
                    order.refundProcessedAt = refundTime;
                }

                // Credit the wallet inside the same transaction
                await creditWallet({
                    userId: order.user,
                    amount: refundAmount,
                    description: `Refund for cancelled product in order ${order.orderId}`,
                    orderId: order._id,
                    reference: `CANCEL:${order._id}:item:${index}`,
                    session
                });

                order.refundTransactions.push({
                    amount: refundAmount,
                    reason: order.refundReason,
                    status: "PROCESSED",
                    refundDestination: "WALLET",
                    itemIndexes: [index],
                    initiatedAt: refundTime,
                    processedAt: refundTime
                });



            } else {

                // COD: nothing was paid, so only the amount due changes.
                // The cancelled product's share of the coupon is removed,
                // the rest of the coupon stays applied.
                const codItemTotal = Number(item.price) * Number(item.quantity);
                const codCouponBefore = Number(order.couponDiscount) || 0;
                const codCouponShare = getItemCouponShare(order, codItemTotal);
                const newCouponDiscount = allCancelledNow
                    ? 0
                    : Math.max(0, round2(codCouponBefore - codCouponShare));

                order.subtotal = newSubtotal;
                order.taxAmount = newTaxAmount;
                order.shippingCharge = newShippingCharge;
                order.couponDiscount = newCouponDiscount;

                // Tax is already included in subtotal.
                order.totalAmount = round2(
                    Math.max(0, newSubtotal - newCouponDiscount) + newShippingCharge
                );
            }




            // Reset the discount summary rather than showing an incorrect discount.
            order.originalTotal = newSubtotal;
            order.discount = 0;

            // If every item is cancelled, cancel the entire order
            const allItemsCancelled = remainingItems.length === 0;




            if (allItemsCancelled) {
                order.orderStatus = "CANCELLED";
            }

            await order.save({ session });
        });

        // Refund is requested only after the cancellation is safely saved
        await runCancellationRefund(refundJob);

        return res.redirect(`/orders/${orderId}?notice=item-cancelled&item=${index}`);

    } catch (error) {
        console.error("Cancel order item error:", error);


        return res.status(400).send(
            error.message || "Unable to cancel this product."
        );

    } finally {
        await session.endSession();
    }
};





// ========================================
// USER: RETURN ORDER PAGE
// ========================================

export const getReturnOrderPage = async (req, res) => {
    try {
        const { orderId } = req.params;
        const { itemIndex } = req.query;

        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return renderOrderNotFound(res);
        }

        const order = await Order.findOne({
            _id: orderId,
            user: req.userId
        }).lean();

        if (!order) {
            return renderOrderNotFound(res);
        }

        if (order.orderStatus !== "DELIVERED") {
            return res.status(400).send(
                "Only delivered orders can be returned."
            );
        }

        let item = null;
        let selectedIndex = null;

        if (itemIndex !== undefined) {
            selectedIndex = Number(itemIndex);

            if (
                !Number.isInteger(selectedIndex) ||
                selectedIndex < 0 ||
                selectedIndex >= order.items.length
            ) {
                return res.status(400).send("Invalid order item.");
            }

            item = order.items[selectedIndex];

            if (!canRequestReturn(item)) {
                return res.status(400).send(
                    "This product cannot be returned again at this stage."
                );
            }
        } else {
            const activeItems = order.items.filter(
                item => item.status !== "CANCELLED"
            );

            if (activeItems.length === 0) {
                return res.status(400).send(
                    "There are no products available to return."
                );
            }

            const allItemsEligible = activeItems.every(
                item => canRequestReturn(item)
            );

            if (!allItemsEligible) {
                return res.status(400).send(
                    "One or more products already have a return request. Please return eligible products individually."
                );
            }
        }

        return res.render("user/returnOrder", {
            order,
            item,
            itemIndex: selectedIndex,
            returnReasons
        });

    } catch (error) {
        console.error("Return page error:", error);

        return res.status(500).send(
            "Unable to load return page."
        );
    }
};


// ========================================
// USER: RETURN ENTIRE ORDER
// ========================================

export const returnOrder = async (req, res) => {
    try {
        const { orderId } = req.params;

        const reason = String(req.body.reason || "").trim();
        const description = String(req.body.description || "").trim();
        const otherReason = String(req.body.otherReason || "").trim();

        const requestedRefundTo = parseRefundDestination(req.body.refundTo);

        if (!returnReasons.includes(reason)) {
            return res.status(400).send(
                "Please select a valid return reason."
            );
        }

        if (reason === "Other" && !otherReason) {
            return res.status(400).send(
                "Please specify your return reason."
            );
        }

        if (description.length > 500 || otherReason.length > 500) {
            return res.status(400).send(
                "Return details cannot exceed 500 characters."
            );
        }

        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return renderOrderNotFound(res);
        }

        const order = await Order.findOne({
            _id: orderId,
            user: req.userId
        });

        if (!order) {
            return renderOrderNotFound(res);
        }

        if (order.orderStatus !== "DELIVERED") {
            return res.status(400).send(
                "Only delivered orders can be returned."
            );
        }

        const activeItems = order.items.filter(
            item => item.status !== "CANCELLED"
        );

        if (activeItems.length === 0) {
            return res.status(400).send(
                "There are no products available to return."
            );
        }

        if (
            !["NONE", undefined, null].includes(order.returnStatus) ||
            !activeItems.every(item => canRequestReturn(item))
        ) {
            return res.status(400).send(
                "This order or one or more products already have a return request."
            );
        }

        const requestedAt = new Date();

        // Save return details for the entire order
        order.returnStatus = "REQUESTED";
        order.returnReason = reason;
        order.returnDescription = description;
        order.otherReturnReason = reason === "Other" ? otherReason : "";
        order.returnRequestedAt = requestedAt;

        // COD has no online payment to go back to, so the refund is a wallet credit
        // Approved returns are always refunded to the ZEITELLE Wallet
        const refundTo = "WALLET";

        order.refundDestination = refundTo;

        // Also save the request against each active product
        for (const item of activeItems) {
            item.refundDestination = refundTo;
            item.returnStatus = "REQUESTED";
            item.returnReason = reason;
            item.returnDescription = description;
            item.otherReturnReason = reason === "Other" ? otherReason : "";
            item.returnRequestedAt = requestedAt;
        }

        await order.save();

        return res.redirect(`/orders/${order._id}`);

    } catch (error) {
        console.error("Return order error:", error);

        return res.status(500).send(
            "Unable to submit return request. Please try again."
        );
    }
};


// ========================================
// USER: RETURN INDIVIDUAL ORDER PRODUCT
// ========================================

export const returnOrderItem = async (req, res) => {
    try {
        const { orderId, itemIndex } = req.params;

        const reason = String(req.body.reason || "").trim();
        const description = String(req.body.description || "").trim();
        const otherReason = String(req.body.otherReason || "").trim();

        const requestedRefundTo = parseRefundDestination(req.body.refundTo);

        if (!returnReasons.includes(reason)) {
            return res.status(400).send(
                "Please select a valid return reason."
            );
        }

        if (reason === "Other" && !otherReason) {
            return res.status(400).send(
                "Please specify your return reason."
            );
        }

        if (description.length > 500 || otherReason.length > 500) {
            return res.status(400).send(
                "Return details cannot exceed 500 characters."
            );
        }

        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return renderOrderNotFound(res);
        }

        const index = Number(itemIndex);

        if (!Number.isInteger(index) || index < 0) {
            return res.status(400).send("Invalid order item.");
        }

        const order = await Order.findOne({
            _id: orderId,
            user: req.userId
        });

        if (!order) {
            return renderOrderNotFound(res);
        }

        if (order.orderStatus !== "DELIVERED") {
            return res.status(400).send(
                "Only delivered orders can be returned."
            );
        }

        if (index >= order.items.length) {
            return res.status(400).send("Order item not found.");
        }

        const item = order.items[index];

        if (!canRequestReturn(item)) {
            return res.status(400).send(
                "This product cannot be returned again at this stage."
            );
        }


        // COD orders must always receive approved refunds in the wallet.
        const refundTo = "WALLET";

        item.refundDestination = refundTo;

        // Save the return request for this product only
        item.returnStatus = "REQUESTED";
        item.returnReason = reason;
        item.returnDescription = description;
        item.otherReturnReason = reason === "Other" ? otherReason : "";
        item.returnRequestedAt = new Date();

        await order.save();


        await order.save();

        return res.redirect(`/orders/${order._id}`);

    } catch (error) {
        console.error("Return order item error:", error);

        return res.status(500).send(
            "Unable to submit product return request. Please try again."
        );
    }
};





// DOWNLOAD ORDER INVOICE (PDF)
export const downloadInvoice = async (req, res) => {
    try {
        const { orderId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return renderOrderNotFound(res);
        }

        const order = await Order.findOne({
            _id: orderId,
            user: req.userId
        }).lean();

        if (!order) {
            return renderOrderNotFound(res);
        }

        return generateInvoicePdf(order, res);

    } catch (error) {
        console.error("Download invoice error:", error);

        if (!res.headersSent) {
            return res.status(500).send(
                "Unable to generate invoice. Please try again."
            );
        }

        res.end();
    }
}