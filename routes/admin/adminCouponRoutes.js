
import express from "express";

import {
    getCoupons,
    getAddCoupon,
    addCoupon,
    getEditCoupon,
    editCoupon,
    deleteCoupon,
    toggleCouponStatus
} from "../../controllers/admin/adminCouponController.js";

import { adminAuthMiddleware } from "../../middleware/adminAuthMiddleware.js";
import adminNoCache from "../../middleware/adminNoCache.js";

const router = express.Router();

router.use(adminNoCache);

// Coupon management page
router.get(
    "/admin/coupons",
    adminAuthMiddleware,
    getCoupons
);

// Add coupon page
router.get(
    "/admin/coupons/add",
    adminAuthMiddleware,
    getAddCoupon
);

// Create coupon
router.post(
    "/admin/coupons/add",
    adminAuthMiddleware,
    addCoupon
);

// Edit coupon page
router.get(
    "/admin/coupons/edit/:id",
    adminAuthMiddleware,
    getEditCoupon
);

// Update coupon
router.post(
    "/admin/coupons/edit/:id",
    adminAuthMiddleware,
    editCoupon
);

// Activate / deactivate coupon
router.post(
    "/admin/coupons/toggle-status/:id",
    adminAuthMiddleware,
    toggleCouponStatus
);

// Delete coupon
router.post(
    "/admin/coupons/delete/:id",
    adminAuthMiddleware,
    deleteCoupon
);

export default router;
