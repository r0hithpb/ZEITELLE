
import express from "express";

import {
    getCart,
    addToCart,
    removeFromCart,
    updateCartQuantity
} from "../../controllers/user/cartController.js";

import {
    getCheckoutPage,
    continueCartCheckout,
    placeCartCodOrder,
    placeCartWalletOrder,
    createCartRazorpayOrder,
    verifyCartRazorpayPayment,
    applyCartCoupon
} from "../../controllers/user/checkoutCartController.js";

import { authMiddleware } from "../../middleware/authMiddleware.js";

const router = express.Router();


// ========================================
// CART ROUTES
// ========================================

// Display cart products
router.get("/", authMiddleware, getCart);

// Add a product to the cart
router.post("/add", authMiddleware, addToCart);

// Remove a cart item
router.post("/remove/:itemId", authMiddleware, removeFromCart);

// Update cart quantity
router.post("/update/:itemId", authMiddleware, updateCartQuantity);


// ========================================
// CART CHECKOUT ROUTES
// ========================================

// Display checkout page
router.get("/checkout", authMiddleware, getCheckoutPage);


// Apply coupon during checkout
router.post("/apply-coupon", authMiddleware, applyCartCoupon);

// Continue checkout and display payment page
router.post("/checkout", authMiddleware, continueCartCheckout);

// Place Cash on Delivery order
router.post("/place-cod", authMiddleware, placeCartCodOrder);

// Place Wallet payment order
router.post(
    "/place-wallet",
    authMiddleware,
    placeCartWalletOrder
);

// Create Razorpay order
router.post(
    "/create-razorpay-order",
    authMiddleware,
    createCartRazorpayOrder
);

// Verify Razorpay payment
router.post(
    "/verify-razorpay-payment",
    authMiddleware,
    verifyCartRazorpayPayment
);


export default router;
