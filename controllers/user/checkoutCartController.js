import Cart from "../../models/cartModel.js";
import Product from "../../models/productModel.js";
import User from "../../models/userModel.js";
import Order from "../../models/orderModel.js";
import Coupon from "../../models/couponModel.js";

import { setMessage } from "../../utils/message.js";
import { generateOrderId } from "../../services/orderIdService.js";
import { calculateOrderPricing } from "../../services/orderPricingService.js";
import { sendOrderConfirmationEmail } from "../../services/emailService.js";

import {
    getWalletByUser,
    debitWallet
} from "../../services/walletService.js";

import { calculateWalletSplit, getOnlineAmount } from "../../services/splitPaymentService.js";

import {
    validateAndCalculateCoupon,
    recordCouponUsage,
    getAvailableCoupons
} from "../../services/couponService.js";

import mongoose from "mongoose";
import crypto from "crypto";
import razorpay, {createRazorpayOrder,refundRazorpayPayment} from "../../services/razorpayService.js";
import {
    applyOffersToOrderItems,
    buildOrderItemPriceFields
} from "../../services/orderOfferService.js";
import { stockMessage } from "../../utils/stockMessage.js";


// ========================================
// NORMALIZE CASE DIAMETER
// ========================================

const normalizeDiameter = (value) => {
    const diameter = Number(
        String(value ?? "")
            .trim()
            .replace(/\s*mm$/i, "")
            .trim()
    );

    return Number.isFinite(diameter) ? diameter : null;
};


// ========================================
// GET VARIANT STOCK
// ========================================

const getVariantStock = (product, size) => {
    const selectedDiameter = normalizeDiameter(size);

    if (selectedDiameter === null) {
        return null;
    }

    const variant = (product.variants || []).find(
        variant =>
            Number(variant.caseDiameter) === selectedDiameter
    );

    return variant ? Number(variant.stock) : null;
};




// ========================================
// DISPLAY CART CHECKOUT PAGE
// ========================================

export const getCheckoutPage = async (req, res) => {
    try {

        const user = await User.findById(req.userId);

        if (!user) {
            setMessage(res, "error", "User not found.");
            return res.redirect("/cart");
        }

        const cart = await Cart.findOne({
            user: req.userId
        }).populate("items.product");

        if (!cart || !cart.items || cart.items.length === 0) {
            setMessage(res, "error", "Your shopping bag is empty.");
            return res.redirect("/cart");
        }

        const unavailableItems = cart.items.filter(item =>
            !item.product || item.product.isDeleted === true
        );

        if (unavailableItems.length > 0) {
            setMessage(
                res,
                "error",
                "Please remove unavailable products before checkout."
            );

            return res.redirect("/cart");
        }

        // Apply active product-specific offers
        const items = await applyOffersToOrderItems(cart.items);

        // Calculate checkout pricing after product offers
        const pricing = calculateOrderPricing(items);

        // Only coupons this customer can still use for this cart
        const availableCoupons = await getAvailableCoupons(
            req.userId,
            pricing.subtotal
        );

        // Find the coupon that gives the biggest discount
        let bestCouponCode = "";
        let bestDiscount = 0;

        availableCoupons.forEach(coupon => {
            let discount = coupon.discountType === "PERCENTAGE"
                ? pricing.subtotal * coupon.discountValue / 100
                : coupon.discountValue;

            if (coupon.maxDiscountAmount) {
                discount = Math.min(discount, coupon.maxDiscountAmount);
            }

            discount = Math.min(discount, pricing.subtotal);

            if (discount > bestDiscount) {
                bestDiscount = discount;
                bestCouponCode = coupon.code;
            }
        });

        

        const cartTotal = pricing.subtotal;

        const selectedAddress =
            user.address.find(address => address.isDefault) ||
            user.address[0] ||
            null;

        // Read notification from cookie
        let successMessage = [];
        let errorMessage = [];

        if (req.cookies?.message) {

            try {
                const notification = JSON.parse(req.cookies.message);

                if (notification.type === "success") {
                    successMessage = [notification.message];

                } else if (notification.type === "error") {
                    errorMessage = [notification.message];
                }

            } catch (messageError) {
                console.error(
                    "Notification parsing error:",
                    messageError
                );
            }

            // Clear notification after reading it
            res.clearCookie("message", {
                httpOnly: true,
                secure: false,
                sameSite: "lax",
                path: "/"
            });
        }

        return res.render("user/checkout", {
            user,
            cart,
            items,
            cartTotal,
            pricing,
            selectedAddress,
            availableCoupons,
            bestCouponCode,

            successMessage:
                successMessage.length > 0
                    ? successMessage
                    : res.locals.successMessage,

            errorMessage:
                errorMessage.length > 0
                    ? errorMessage
                    : res.locals.errorMessage
        });

    } catch (error) {

        console.error("Checkout page error:", error);

        setMessage(
            res,
            "error",
            "Unable to load checkout page."
        );

        return res.redirect("/cart");
    }
};






// ========================================
// APPLY COUPON DURING CART CHECKOUT
// ========================================

export const applyCartCoupon = async (req, res) => {
    try {
        const { couponCode } = req.body;

        // 1. Fetch the latest cart
        const cart = await Cart.findOne({
            user: req.userId
        }).populate("items.product");

        if (!cart || !cart.items || cart.items.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Your shopping bag is empty."
            });
        }

        // 2. Validate cart products
        const unavailableItems = cart.items.filter(item =>
            !item.product || item.product.isDeleted === true
        );

        if (unavailableItems.length > 0) {
            return res.status(400).json({
                success: false,
                message: "Your cart contains an unavailable product."
            });
        }

        // 3. Apply active product-specific offers
        const items = await applyOffersToOrderItems(cart.items);

        

        // 4. Calculate subtotal after product offers
        const basePricing = calculateOrderPricing(items);

        // 5. Validate coupon against the discounted subtotal
        const couponResult = await validateAndCalculateCoupon(
            couponCode,
            req.userId,
            basePricing.subtotal
        );

        // 6. Calculate final payable amount
        const finalPricing = calculateOrderPricing(
            items,
            couponResult.couponDiscount
        );

        // 6. Return updated pricing to the checkout page
        return res.status(200).json({
            success: true,
            message: `Coupon ${couponResult.coupon.code} applied successfully.`,
            coupon: {
                code: couponResult.coupon.code,
                discount: couponResult.couponDiscount
            },
            pricing: {
                subtotal: finalPricing.subtotal,
                couponDiscount: finalPricing.couponDiscount,
                shippingCharge: finalPricing.shippingCharge,
                totalAmount: finalPricing.totalAmount
            }
        });

    } catch (error) {
        console.error("Apply cart coupon error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Unable to apply coupon."
        });
    }
};





// ========================================
// CONTINUE CART CHECKOUT TO PAYMENT
// ========================================

export const continueCartCheckout = async (req, res) => {
    try {
        const { selectedAddress } = req.body;

        const user = await User.findById(req.userId);

        if (!user) {
            setMessage(res, "error", "User not found.");
            return res.redirect("/cart");
        }

        // Verify that the selected address belongs to this user
        const address = user.address.id(selectedAddress);

        if (!address) {
            setMessage(
                res,
                "error",
                "Please select a valid delivery address."
            );

            return res.redirect("/cart/checkout");
        }

        // Fetch the latest cart
        const cart = await Cart.findOne({
            user: req.userId
        }).populate("items.product");

        if (!cart || cart.items.length === 0) {
            setMessage(res, "error", "Your shopping bag is empty.");
            return res.redirect("/cart");
        }

        // Check unavailable products
        const unavailableItems = cart.items.filter(item =>
            !item.product || item.product.isDeleted === true
        );

        if (unavailableItems.length > 0) {
            setMessage(
                res,
                "error",
                "Please remove unavailable products before continuing."
            );

            return res.redirect("/cart");
        }

        // Apply active product-specific offers
        const items = await applyOffersToOrderItems(cart.items);

        // Calculate checkout pricing after product offers
        const pricing = calculateOrderPricing(items);

        // Validate the coupon if the customer applied one
        let appliedCoupon = null;
        let couponDiscount = 0;

        const couponCode = req.body.couponCode?.trim();

        if (couponCode) {
            const couponResult = await validateAndCalculateCoupon(
                couponCode,
                req.userId,
                pricing.subtotal
            );

            appliedCoupon = couponResult.coupon;
            couponDiscount = couponResult.couponDiscount;
        }

        // Recalculate pricing with coupon discount
        const finalPricing = calculateOrderPricing(
            items,
            couponDiscount
        );


        // Fetch the user's current wallet balance
        const wallet = await getWalletByUser(req.userId);
        const walletBalance = Number(wallet?.balance || 0);

        console.log("RENDERING ZEITELLE PAYMENT PAGE");
console.log("Wallet balance:", walletBalance);

        return res.render("user/payment", {
            user,
            items,
            address,
            pricing: finalPricing,
            totalAmount: finalPricing.totalAmount,
            walletBalance,

            appliedCoupon: appliedCoupon
                ? {
                    id: appliedCoupon._id,
                    code: appliedCoupon.code
                }
                : null
        });


    } catch (error) {
        console.error("Continue cart checkout error:", error);

        setMessage(
            res,
            "error",
            "Unable to continue checkout."
        );

        return res.redirect("/cart/checkout");
    }
};


// ========================================
// PLACE CART COD ORDER
// ========================================

export const placeCartCodOrder = async (req, res) => {

    const session = await mongoose.startSession();

    let orderSaved = false;

    try {
        const { selectedAddress } = req.body;

        // 1. Validate user
        const user = await User.findById(req.userId);

        if (!user) {
            setMessage(res, "error", "User not found.");
            return res.redirect("/cart");
        }

        // 2. Validate selected address
        const address = user.address.id(selectedAddress);

        if (!address) {
            setMessage(
                res,
                "error",
                "Please select a valid address."
            );

            return res.redirect("/cart/checkout");
        }

        // 3. Fetch latest cart
        const cart = await Cart.findOne({
            user: req.userId
        }).populate("items.product");

        console.log("CART DETAILS:", {
            cartFound: Boolean(cart),
            itemCount: cart?.items?.length
        });

        if (!cart || cart.items.length === 0) {
            setMessage(
                res,
                "error",
                "Your shopping bag is empty."
            );

            return res.redirect("/cart");
        }

            // 4. Apply active product-specific offers
            const itemsWithOffers = await applyOffersToOrderItems(cart.items);

            // Validate products and quantities
            const orderItems = [];

            for (const [index, item] of itemsWithOffers.entries()) {

            const product = item.product;
            const quantity = Number(item.quantity);
            const size = normalizeDiameter(item.size);

            console.log(`VALIDATING CART ITEM ${index + 1}:`, {
                productName: product?.productName,
                productId: product?._id,
                quantity: item.quantity,
                originalSize: item.size,
                normalizedSize: size,
                productExists: Boolean(product),
                isDeleted: product?.isDeleted
            });

            if (!product || product.isDeleted === true) {
                setMessage(
                    res,
                    "error",
                    "A product is unavailable."
                );

                return res.redirect("/cart");
            }

            if (
                !Number.isSafeInteger(quantity) ||
                quantity < 1 ||
                size === null
            ) {
                setMessage(
                    res,
                    "error",
                    "Invalid product quantity or size."
                );

                return res.redirect("/cart");
            }

            const variantStock = getVariantStock(product, size);

            console.log("VARIANT STOCK CHECK:", {
                productName: product.productName,
                selectedSize: size,
                variantStock,
                requestedQuantity: quantity,
                variants: product.variants
            });

            if (variantStock === null || variantStock < quantity) {
                setMessage(
                    res,
                    "error",
                    `${product.productName} does not have enough stock for the selected size.`
                );

                return res.redirect("/cart");
            }

            const offerPricing = item.offerPricing;

            orderItems.push({
                product: product._id,
                productName: product.productName,
                image: product.image?.[0] || "",

                // Final price after product offer
                price: offerPricing.finalUnitPrice,

                // Price before product offer
                priceBeforeOffer: offerPricing.originalUnitPrice,

                // Product offer snapshot
                offerName: offerPricing.appliedOffer?.offerName || "",
                offerDiscountPercentage:
                    offerPricing.appliedOffer?.discountPercentage || 0,
                offerDiscountPerUnit: offerPricing.discountPerUnit,

                quantity,
                size: String(size)
            });
        }

        console.log("ALL CART ITEMS VALIDATED SUCCESSFULLY");

        // 5. Calculate final pricing
        const couponCode = req.body.couponCode?.trim();

        let appliedCoupon = null;
        let couponDiscount = 0;

        if (couponCode) {
            const couponResult = await validateAndCalculateCoupon(
                couponCode,
                req.userId,
                calculateOrderPricing(itemsWithOffers).subtotal
            );

            appliedCoupon = couponResult.coupon;
            couponDiscount = couponResult.couponDiscount;
        }

        // Calculate final pricing after product offers and coupon
        const pricing = calculateOrderPricing(
            itemsWithOffers,
            couponDiscount
        );




        // 6. Generate unique order ID
        const orderId = await generateOrderId();

        let order;

        // 7. Deduct stock, create order and record coupon usage
        //    together in one MongoDB transaction.
        await session.withTransaction(async () => {

            // Deduct inventory
            for (const item of cart.items) {

                const productId = item.product._id;
                const quantity = Number(item.quantity);
                const size = normalizeDiameter(item.size);

                const result = await Product.updateOne(
                    {
                        _id: productId,
                        isDeleted: { $ne: true },
                        stock: { $gte: quantity },
                        variants: {
                            $elemMatch: {
                                caseDiameter: size,
                                stock: { $gte: quantity }
                            }
                        }
                    },
                    {
                        $inc: {
                            stock: -quantity,
                            "variants.$.stock": -quantity
                        }
                    },
                    { session }
                );

                if (result.modifiedCount !== 1) {
                    throw new Error(
                        "Stock changed while placing your order. Please try again."
                    );
                }
            }

            // Create order
            order = new Order({

                orderId,

                user: req.userId,

                items: orderItems,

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

                coupon: appliedCoupon?._id || null,

                couponCode: appliedCoupon?.code || "",

                couponDiscount: pricing.couponDiscount,

                taxAmount: pricing.taxAmount,

                shippingCharge: pricing.shippingCharge,

                totalAmount: pricing.totalAmount,

                checkoutType: "CART",
                paymentMethod: "COD",
                paymentStatus: "PENDING",
                orderStatus: "PLACED"
            });

            await order.save({ session });

            // Record coupon usage only if this order has a coupon.
            if (appliedCoupon) {
                await recordCouponUsage(
                    appliedCoupon._id,
                    req.userId,
                    session
                );
            }
        });

        orderSaved = true;

        console.log("ORDER SAVED SUCCESSFULLY:", order._id);

        // Send order confirmation email (runs in background, never blocks or breaks the order)
        sendOrderConfirmationEmail(order._id);


        // 9. Clear cart after successful order creation
        cart.items = [];

        await cart.save();

        console.log("CART CLEARED SUCCESSFULLY");

        setMessage(
            res,
            "success",
            "Your COD order has been placed successfully."
        );

        return res.redirect(`/orders/${order._id}/success`);

    
    } catch (error) {

        console.error("Place cart COD order error:", error);

        // If the order was already saved, do not ask the customer
        // to place the same order again.
        if (orderSaved) {

            console.error(
                "Order was saved, but a later operation failed."
            );

            return res.status(500).send(
                "Your order has been saved, but confirmation could not be completed. Please check your orders before trying again."
            );
        }

        setMessage(
            res,
            "error",
            error.message || "Unable to place your order. Please try again."
        );

        return res.redirect("/cart");

    } finally {

        // Always close the MongoDB session.
        await session.endSession();

    }
};





// ========================================
// PLACE CART WALLET ORDER
// ========================================

export const placeCartWalletOrder = async (req, res) => {
    console.log("========== WALLET CHECKOUT STARTED ==========");
console.log("User ID:", req.userId);
console.log("Selected address:", req.body.selectedAddress);

    const session = await mongoose.startSession();
    let orderSaved = false;

    try {
        const { selectedAddress } = req.body;

        // 1. Validate user
        const user = await User.findById(req.userId);

        if (!user) {
            throw new Error("User not found.");
        }

        // 2. Validate selected address
        const address = user.address.id(selectedAddress);

        if (!address) {
            throw new Error("Please select a valid delivery address.");
        }

        // 3. Fetch latest cart
        const cart = await Cart.findOne({
            user: req.userId
        }).populate("items.product");

        if (!cart || cart.items.length === 0) {
            throw new Error("Your shopping bag is empty.");
        }

        // 4. Apply active offers (larger of product / category offer)
        const itemsWithOffers = await applyOffersToOrderItems(cart.items);

        // 4b. Validate products and quantities
        const orderItems = [];

        for (const item of itemsWithOffers) {
            const product = item.product;
            const quantity = Number(item.quantity);
            const size = normalizeDiameter(item.size);

            if (!product || product.isDeleted === true) {
                throw new Error("A product is unavailable.");
            }

            if (
                !Number.isSafeInteger(quantity) ||
                quantity < 1 ||
                size === null
            ) {
                throw new Error("Invalid product quantity or size.");
            }

            const variantStock = getVariantStock(product, size);

            if (variantStock === null || variantStock < quantity) {
                throw new Error(
                    `${product.productName} does not have enough stock for the selected size.`
                );
            }

            orderItems.push({
                product: product._id,
                productName: product.productName,
                image: product.image?.[0] || "",

                // Offer price actually charged + offer snapshot
                ...buildOrderItemPriceFields(item.offerPricing),

                quantity,
                size: String(size)
            });
        }

        // 5. Validate coupon and calculate final pricing
        const basePricing = calculateOrderPricing(itemsWithOffers);

        let appliedCoupon = null;
        let couponDiscount = 0;

        const couponCode = req.body.couponCode?.trim();

        if (couponCode) {
            const couponResult = await validateAndCalculateCoupon(
                couponCode,
                req.userId,
                basePricing.subtotal
            );

            appliedCoupon = couponResult.coupon;
            couponDiscount = couponResult.couponDiscount;
        }

        const pricing = calculateOrderPricing(
            itemsWithOffers,
            couponDiscount
        );

        if (
            !Number.isFinite(pricing.totalAmount) ||
            pricing.totalAmount <= 0
        ) {
            throw new Error("Invalid order amount.");
        }

        // 6. Generate order ID
        const orderId = await generateOrderId();

        let order;

        // 7. Deduct wallet, deduct stock and create order atomically
        await session.withTransaction(async () => {

            // Create order document
            order = new Order({
                orderId,
                user: req.userId,
                items: orderItems,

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

                coupon: appliedCoupon?._id || null,
                couponCode: appliedCoupon?.code || "",
                couponDiscount: pricing.couponDiscount,

                taxAmount: pricing.taxAmount,
                shippingCharge: pricing.shippingCharge,
                totalAmount: pricing.totalAmount,
                amountPaid: pricing.totalAmount,

                checkoutType: "CART",
                paymentMethod: "WALLET",
                paymentStatus: "PAID",
                orderStatus: "PLACED"
            });

            // Deduct wallet balance
            console.log("Wallet debit started. Amount:", pricing.totalAmount);

            const updatedWallet = await debitWallet({
                userId: req.userId,
                amount: pricing.totalAmount,
                description: `Payment for order ${orderId}`,
                orderId: order._id,
                reference: `ORDER:${orderId}:WALLET_PAYMENT`,
                session
            });

            console.log("Wallet debit completed.");
            console.log("Wallet balance after debit:", updatedWallet?.balance);
            console.log(
                "Wallet transactions:",
                updatedWallet?.transactions?.map(txn => ({
                    type: txn.type,
                    amount: txn.amount,
                    reference: txn.reference
                }))
            );

            // Deduct inventory
            for (const item of cart.items) {
                const productId = item.product._id;
                const quantity = Number(item.quantity);
                const size = normalizeDiameter(item.size);

                const result = await Product.updateOne(
                    {
                        _id: productId,
                        isDeleted: { $ne: true },
                        stock: { $gte: quantity },
                        variants: {
                            $elemMatch: {
                                caseDiameter: size,
                                stock: { $gte: quantity }
                            }
                        }
                    },
                    {
                        $inc: {
                            stock: -quantity,
                            "variants.$.stock": -quantity
                        }
                    },
                    { session }
                );

                if (result.modifiedCount !== 1) {
                    throw new Error(
                        `Stock changed for ${item.product.productName}. Please try again.`
                    );
                }
            }

            // Save order
            await order.save({ session });

            // Record coupon usage
            if (appliedCoupon) {
                await recordCouponUsage(
                    appliedCoupon._id,
                    req.userId,
                    session
                );
            }
        });

        orderSaved = true;

        // Send order confirmation email (runs in background, never blocks or breaks the order)
        sendOrderConfirmationEmail(order._id);

        // 8. Clear cart after successful transaction
        cart.items = [];
        await cart.save();

        setMessage(
            res,
            "success",
            "Your wallet payment was successful and your order has been placed."
        );

        return res.redirect(`/orders/${order._id}/success`);

    } catch (error) {
        console.error("Place cart wallet order error:", error);

        if (orderSaved) {
            return res.status(500).send(
                "Your order has been saved, but confirmation could not be completed. Please check your orders."
            );
        }

        setMessage(
            res,
            "error",
            error.message || "Unable to place your wallet order."
        );

        return res.redirect("/cart");

    } finally {
        await session.endSession();
    }
};



// ========================================
// CART: CREATE RAZORPAY PAYMENT ORDER
// ========================================

export const createCartRazorpayOrder = async (req, res) => {
    try {
        const { selectedAddress } = req.body;

        const user = await User.findById(req.userId);
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found." });
        }

        const address = user.address.id(selectedAddress);
        if (!address) {
            return res.status(400).json({ success: false, message: "Please select a valid delivery address." });
        }

        const cart = await Cart.findOne({ user: req.userId }).populate("items.product");
        if (!cart || cart.items.length === 0) {
            return res.status(400).json({ success: false, message: "Your shopping bag is empty." });
        }

        // Apply active offers (larger of product / category offer)
        const itemsWithOffers = await applyOffersToOrderItems(cart.items);

        // Validate every item and build the order snapshot
        const orderItems = [];

        for (const item of itemsWithOffers) {
            const product = item.product;
            const quantity = Number(item.quantity);
            const size = normalizeDiameter(item.size);

            if (!product || product.isDeleted === true) {
                return res.status(400).json({ success: false, message: "A product in your bag is unavailable." });
            }

            if (!Number.isSafeInteger(quantity) || quantity < 1 || size === null) {
                return res.status(400).json({ success: false, message: "Invalid product quantity or size." });
            }

            const variantStock = getVariantStock(product, size);
            if (variantStock === null || variantStock < quantity) {
                return res.status(400).json({
                    success: false,
                    message: stockMessage({
                        productName: product.productName,
                        diameter: size,
                        available: variantStock === null ? 0 : variantStock
                    })
                });
            }

            orderItems.push({
                product: product._id,
                productName: product.productName,
                image: product.image?.[0] || "",

                // Offer price actually charged + offer snapshot
                ...buildOrderItemPriceFields(item.offerPricing),

                quantity,
                size: String(size)
            });
        }

        // Calculate base pricing
        const basePricing = calculateOrderPricing(itemsWithOffers);

        // Validate coupon
        const couponCode = req.body.couponCode?.trim();

        let appliedCoupon = null;
        let couponDiscount = 0;

        if (couponCode) {
            const couponResult = await validateAndCalculateCoupon(
                couponCode,
                req.userId,
                basePricing.subtotal
            );

            appliedCoupon = couponResult.coupon;
            couponDiscount = couponResult.couponDiscount;
        }

        // Calculate final pricing
        const pricing = calculateOrderPricing(
            itemsWithOffers,
            couponDiscount
        );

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
                    message: "Your wallet balance covers this order. Please choose Pay with Wallet."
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

        const razorpayOrder = await createRazorpayOrder(
            razorpayAmount,
            orderId
        );



        // Pending order: stock is NOT deducted and the cart is NOT cleared yet
        const order = new Order({
            orderId,
            user: req.userId,
            items: orderItems,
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

            coupon: appliedCoupon?._id || null,
            couponCode: appliedCoupon?.code || "",
            couponDiscount: pricing.couponDiscount,

            taxAmount: pricing.taxAmount,
            shippingCharge: pricing.shippingCharge,
            totalAmount: pricing.totalAmount,
            checkoutType: "CART",
            paymentMethod: "RAZORPAY",
            paymentStatus: "PENDING",
            orderStatus: "PENDING",
            walletAmountUsed,
            razorpayAmount,
            razorpayOrderId: razorpayOrder.id
        });

        await order.save();

        return res.status(200).json({
            success: true,
            key: process.env.RAZORPAY_KEY_ID,
            razorpayOrderId: razorpayOrder.id,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            applicationOrderId: order._id,
            customer: {
                name: `${user.firstName} ${user.lastName}`,
                email: user.email,
                contact: address.phone
            }
        });

    } catch (error) {
        console.error("Create cart Razorpay order error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to create payment order. Please try again."
        });
    }
};


// ========================================
// CART: VERIFY RAZORPAY PAYMENT
// ========================================

export const verifyCartRazorpayPayment = async (req, res) => {
    const session = await mongoose.startSession();

    let applicationOrder = null;
    let verifiedPayment = null;

    try {
        const {
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature,
            applicationOrderId
        } = req.body;

        if (
            !razorpay_order_id ||
            !razorpay_payment_id ||
            !razorpay_signature ||
            !mongoose.Types.ObjectId.isValid(applicationOrderId)
        ) {
            return res.status(400).json({ success: false, message: "Invalid payment details." });
        }

        const order = await Order.findOne({
            _id: applicationOrderId,
            user: req.userId,
            razorpayOrderId: razorpay_order_id,
            paymentMethod: "RAZORPAY",
            checkoutType: "CART"
        });

        applicationOrder = order;

        if (!order) {
            return res.status(404).json({ success: false, message: "Payment order not found." });
        }

        // Verify signature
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
            return res.status(400).json({ success: false, message: "Payment signature verification failed." });
        }

        // Confirm with Razorpay directly
        const payment = await razorpay.payments.fetch(razorpay_payment_id);

        if (
            payment.order_id !== razorpay_order_id ||
            payment.status !== "captured" ||
            Number(payment.amount) !== Math.round(getOnlineAmount(order) * 100) ||
            payment.currency !== "INR"
        ) {
            return res.status(400).json({ success: false, message: "Payment has not been successfully captured." });
        }

        verifiedPayment = payment;

        let alreadyPaid = false;

        await session.withTransaction(async () => {
            const currentOrder = await Order.findOne({
                _id: applicationOrderId,
                user: req.userId,
                razorpayOrderId: razorpay_order_id
            }).session(session);

            if (!currentOrder) throw new Error("Order not found.");

            if (currentOrder.paymentStatus === "PAID") {
                if (currentOrder.razorpayPaymentId !== razorpay_payment_id) {
                    throw new Error("This order has already been paid.");
                }
                alreadyPaid = true;
                return;
            }

            if (currentOrder.paymentStatus !== "PENDING" || currentOrder.orderStatus !== "PENDING") {
                throw new Error("This order is no longer awaiting payment.");
            }

            // Split payment: take the wallet part now. If the balance is no
            // longer enough, the transaction fails and the Razorpay part is
            // refunded by the error handler below.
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

            // Record coupon usage only for a successfully verified payment.
            if (currentOrder.coupon) {
                await recordCouponUsage(
                    currentOrder.coupon,
                    req.userId,
                    session
                );
            }

            // Deduct stock only after verified payment
            for (const item of currentOrder.items) {
                const diameter = normalizeDiameter(item.size);
                if (diameter === null) throw new Error("Invalid product variant.");

                const stockResult = await Product.updateOne(
                    {
                        _id: item.product,
                        isDeleted: { $ne: true },
                        stock: { $gte: item.quantity },
                        variants: {
                            $elemMatch: {
                                caseDiameter: diameter,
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
                            diameter
                        })
                    );
                }
            }

            currentOrder.paymentStatus = "PAID";
            currentOrder.razorpayPaymentId = razorpay_payment_id;
            currentOrder.amountPaid = currentOrder.totalAmount;
            currentOrder.orderStatus = "PLACED";

            await currentOrder.save({ session });
        });

        // Clear the cart only after a successful first-time payment
        if (!alreadyPaid) {
            try {
                const cart = await Cart.findOne({ user: req.userId });
                if (cart) {
                    cart.items = [];
                    await cart.save();
                }
            } catch (cartError) {
                console.error("Cart cleanup error after payment:", cartError);
            }
        }

        // Send order confirmation email only for the first successful verification
        if (!alreadyPaid) {
            sendOrderConfirmationEmail(applicationOrderId);
        }

        return res.status(200).json({
            success: true,
            message: "Payment verified successfully.",
            redirectUrl: `/orders/${applicationOrderId}/success`
        });

} catch (error) {
    console.error("Cart Razorpay verification error:", error);

    // Refund only when Razorpay confirmed that payment was captured.
    if (verifiedPayment && applicationOrder) {
        try {
            // Check the latest database state before initiating a refund.
            const latestOrder = await Order.findById(
                applicationOrder._id
            );

            // The transaction may have committed successfully even if
            // an error occurred afterwards. Never refund a completed order.
            if (
                latestOrder?.paymentStatus === "PAID" &&
                latestOrder.razorpayPaymentId === verifiedPayment.id
            ) {
                return res.status(200).json({
                    success: true,
                    message: "Payment verified successfully.",
                    redirectUrl: `/orders/${latestOrder._id}/success`
                });
            }

            // Atomically claim the refund operation to prevent
            // duplicate refund requests.
            const refundOrder = await Order.findOneAndUpdate(
                {
                    _id: applicationOrder._id,
                    paymentStatus: "PENDING",
                    refundStatus: "NOT_INITIATED"
                },
                {
                    $set: {
                        paymentStatus: "REFUND_PENDING",
                        razorpayPaymentId: verifiedPayment.id,
                        refundStatus: "PENDING",
                        refundAmount: getOnlineAmount(applicationOrder),
                        refundReason: "Order processing failed after payment capture.",
                        refundInitiatedAt: new Date()
                    }
                },
                { new: true }
            );

            if (!refundOrder) {
                const latestState = await Order.findById(
                    applicationOrder._id
                );

                if (
                    latestState?.paymentStatus === "PAID" &&
                    latestState.razorpayPaymentId === verifiedPayment.id
                ) {
                    return res.status(200).json({
                        success: true,
                        message: "Payment verified successfully.",
                        redirectUrl: `/orders/${latestState._id}/success`
                    });
                }

                return res.status(202).json({
                    success: false,
                    message: "Your payment was captured. Refund processing is already underway or requires attention. Please contact support if the refund status does not update."
                });
            }

            // Initiate the actual Razorpay refund.
            const refund = await refundRazorpayPayment(
                verifiedPayment.id,
                refundOrder.refundAmount,
                refundOrder.orderId,
                refundOrder.refundReason
            );

            const refundProcessed = refund.status === "processed";

            await Order.updateOne(
                { _id: refundOrder._id },
                {
                    $set: {
                        razorpayRefundId: refund.id,
                        refundStatus: refundProcessed
                            ? "PROCESSED"
                            : "PENDING",
                        paymentStatus: refundProcessed
                            ? "REFUNDED"
                            : "REFUND_PENDING",
                        refundProcessedAt: refundProcessed
                            ? new Date()
                            : null
                    }
                }
            );

            return res.status(200).json({
                success: false,
                refunded: refundProcessed,
                message: refundProcessed
                    ? "Payment was captured, but order processing failed. Your refund has been processed."
                    : "Payment was captured, but order processing failed. Your refund has been initiated and is awaiting processing."
            });

        } catch (refundError) {
            console.error(
                "Automatic refund processing error:",
                refundError
            );

            // If the refund API fails, the money may still be with us.
            // Keep payment marked as PAID and flag the refund as FAILED
            // so it can be investigated and retried safely.
            try {
                await Order.updateOne(
                    {
                        _id: applicationOrder._id,
                        paymentStatus: "REFUND_PENDING",
                        refundStatus: "PENDING"
                    },
                    {
                        $set: {
                            paymentStatus: "PAID",
                            refundStatus: "FAILED",
                            refundReason:
                                "Automatic refund failed: " +
                                (refundError.message || "Unknown error")
                        }
                    }
                );
            } catch (updateError) {
                console.error(
                    "Unable to update failed refund status:",
                    updateError
                );
            }

            return res.status(500).json({
                success: false,
                message: "Your payment was captured, but automatic refund initiation failed. Please contact customer support."
            });
        }
    }

    return res.status(400).json({
        success: false,
        message: error.message || "Unable to verify payment."
    });

} finally {
    await session.endSession();
    }
};