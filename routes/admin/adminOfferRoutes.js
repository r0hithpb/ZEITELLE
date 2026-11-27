
import express from "express";

import {
    getOffers,
    getAddOffer,
    addOffer,
    getEditOffer,
    editOffer,
    deleteOffer,
    toggleOfferStatus
} from "../../controllers/admin/adminOfferController.js";

import { adminAuthMiddleware } from "../../middleware/adminAuthMiddleware.js";
import adminNoCache from "../../middleware/adminNoCache.js";

const router = express.Router();

router.use(adminNoCache);

// Offers management page
router.get(
    "/admin/offers",
    adminAuthMiddleware,
    getOffers
);

// Add offer page
router.get(
    "/admin/offers/add",
    adminAuthMiddleware,
    getAddOffer
);

// Create offer
router.post(
    "/admin/offers/add",
    adminAuthMiddleware,
    addOffer
);

// Edit offer page
router.get(
    "/admin/offers/edit/:id",
    adminAuthMiddleware,
    getEditOffer
);

// Update offer
router.post(
    "/admin/offers/edit/:id",
    adminAuthMiddleware,
    editOffer
);

// Activate / deactivate offer
router.post(
    "/admin/offers/toggle-status/:id",
    adminAuthMiddleware,
    toggleOfferStatus
);

// Delete offer
router.post(
    "/admin/offers/delete/:id",
    adminAuthMiddleware,
    deleteOffer
);

export default router;
