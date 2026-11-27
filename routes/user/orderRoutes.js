
import express from "express";

import {
    getBuyNowCheckout,
    applyBuyNowCoupon,
    continueBuyNowCheckout,
    placeBuyNowCodOrder,
    placeBuyNowWalletOrder,
    createBuyNowRazorpayOrder,
    retryBuyNowRazorpayPayment,
    verifyBuyNowRazorpayPayment,
    getMyOrders,
    getOrderDetails,
    getOrderSuccessPage,
    getCancelOrderPage,
    getPaymentFailurePage,
    cancelOrder,
    cancelOrderItem,
    getReturnOrderPage,
    returnOrder,
    returnOrderItem,
    downloadInvoice
} from "../../controllers/user/orderController.js";

import { authMiddleware } from "../../middleware/authMiddleware.js";

const router = express.Router();

// ========================================
// BUY NOW CHECKOUT
// ========================================

// Display Buy Now checkout
router.get("/buy-now", authMiddleware, getBuyNowCheckout);

// Apply coupon to Buy Now checkout
router.post("/buy-now/apply-coupon", authMiddleware, applyBuyNowCoupon);

// Validate checkout and continue
router.post("/buy-now", authMiddleware, continueBuyNowCheckout);

// Place Buy Now Cash on Delivery order
router.post(
    "/buy-now/place-cod",
    authMiddleware,
    placeBuyNowCodOrder
);

// Place Buy Now ZEITELLE Wallet order
router.post(
    "/buy-now/place-wallet",
    authMiddleware,
    placeBuyNowWalletOrder
);



router.post(
    "/buy-now/create-razorpay-order",
    authMiddleware,
    createBuyNowRazorpayOrder
);



// Retry an existing Buy Now Razorpay payment
router.post(
    "/:orderId/retry-razorpay-payment",
    authMiddleware,
    retryBuyNowRazorpayPayment
);





router.post(
    "/buy-now/verify-razorpay-payment",
    authMiddleware,
    verifyBuyNowRazorpayPayment
);




 // ========================================
 // USER ORDER MANAGEMENT
 // ========================================

 // Display logged-in user's orders
 router.get("/my-orders", authMiddleware, getMyOrders);

 // Return order page
 router.get("/:orderId/return", authMiddleware, getReturnOrderPage);

 // Submit return for entire order
 router.post("/:orderId/return", authMiddleware, returnOrder);

 // Submit return for an individual product
 router.post(
     "/:orderId/items/:itemIndex/return",
     authMiddleware,
     returnOrderItem
 );

 // Cancellation page
 router.get("/:orderId/cancel", authMiddleware, getCancelOrderPage);


router.get(
    "/:orderId/payment-failed",
    authMiddleware,
    getPaymentFailurePage
);

 // Cancel entire order
 router.post("/:orderId/cancel", authMiddleware, cancelOrder);

 // Cancel individual product
 router.post(
     "/:orderId/items/:itemIndex/cancel",
     authMiddleware,
     cancelOrderItem
 );

 // Download order invoice
router.get("/:orderId/invoice", authMiddleware, downloadInvoice);


 // Display successful order confirmation
router.get(
    "/:orderId/success",
    authMiddleware,
    getOrderSuccessPage
);



 // Display individual order details
 router.get("/:orderId", authMiddleware, getOrderDetails);


 export default router;